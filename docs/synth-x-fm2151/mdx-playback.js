// SPDX-License-Identifier: BSD-3-Clause
// MXDRV command layout: https://github.com/vampirefrog/mdxtools/blob/master/docs/MDX.md
import {mixPcm8} from './pcm8-mix.js';
import {readMdxLayout,readPdxLayout,pdxSlotsPerBank} from './mdx.js';

const clock=4000000;
const steps=[42,40,37,34,32,29,26,24,21,18,16,13,10,8,5,2];
const carriers=[8,8,8,8,12,14,14,15];
const semitones=[0,1,2,4,5,6,8,9,10,12,13,14];

// Fade timing and carrier TL changes measured with MXDRVg (REFERENCES.md).
function applyFade(events,lastTick,pcm8) {
  const output=[],baseTL=new Map(),algorithms=new Uint8Array(8);
  const mutedParts=new Set();
  let attenuation=0,interval=0,next=Infinity;
  function faded(reg,value) {
    const mask=carriers[algorithms[reg&7]];
    return (mask&(1<<((reg-0x60)>>3))) ? Math.min(127,value+attenuation) : value;
  }
  function advance(until) {
    while (next<=until) {
      if (++attenuation===63) {
        for(let ch=0;ch<8;ch++) output.push({tick:next,register:8,value:ch});
        if(pcm8) output.push({tick:next,register:'stop',value:0,channel:0});
        return true;
      }
      for(const [reg,base] of baseTL) {
        const value=faded(reg,base);
        if(value!==base) output.push({tick:next,register:reg,value});
      }
      next+=interval;
    }
    return false;
  }
  for(const e of events) {
    if(advance(e.tick)) break;
    if(e.register==='fade') {
      interval=(e.value>>1)+2;
      next=e.tick+interval;
    } else if(!pcm8 && e.register==='sample' && attenuation>=11) {
      // MXDRVg stops accepting new single-channel ADPCM notes at step 11.
      continue;
    } else if(e.register==='volume') {
      const level=steps.findLastIndex(a=>a>=e.baseAttenuation+attenuation);
      if(level<0) mutedParts.add(e.channel);
      else mutedParts.delete(e.channel);
      output.push({...e,value:Math.max(0,level)});
    } else if(e.register==='pan' && mutedParts.has(e.channel)) {
      output.push({...e,value:0});
    } else if(e.register>=0x60 && e.register<0x80) {
      baseTL.set(e.register,e.value&127);
      output.push({...e,value:faded(e.register,e.value&127)});
    } else {
      if(e.register>=0x20 && e.register<0x28) algorithms[e.register&7]=e.value&7;
      output.push(e);
    }
  }
  if(attenuation<63) advance(lastTick);
  return {events:output,lastTick:Math.min(next,lastTick),fadeEnded:attenuation===63};
}

// Fine volume encodes the attenuation in the low seven bits (YURAYSAN, MXDRV data notes).
// https://w.atwiki.jp/mxdrv/pages/23.html
// Share the VGM timeline for OPM and ADPCM, with separate streams for split PCM8 output.
export function mdxPlayback(bytes,pdxBytes) {
  return encodeMdxTimeline(compileMdxTimeline(bytes,pdxBytes));
}

export function compileMdxTimeline(bytes,pdxBytes) {
  const {bank,patches,sequences}=readMdxLayout(bytes);
  if (bank && !pdxBytes) throw Error('Select PDX '+bank+' for this song.');
  const pdx=pdxBytes ? readPdxLayout(pdxBytes) : {bankCount:0,samples:[]};
  const samplesBySlot=new Map(pdx.samples.map(s=>[s.slot,s.bytes]));
  const usedSlots=new Set();
  let events=[];
  const pcm8=sequences.length===16;
  let lastTick=0, operations=0;
  let eventCount=0;
  const trackEvents=sequences.map(()=>[]);
  function* readTrack(ch,track) {
    function event(tick,register,value,channel,baseAttenuation) {
      if (++eventCount>500000) throw Error('MDX exceeds the playback event limit.');
      trackEvents[ch].push({tick,register,value,channel,baseAttenuation});
    }
    let sensitivity=0,hardwareLfoSync=false,pcmBank=0,pcmRate=4;
    let pos=0,tick=0,volume=8,pan=3,patch,gate=8,detune=0,legato=false,held=false,delay=0;
    let glide=0,lfo=null,lfoEnabled=false,lfoDelay=0,lfoWait=0;
    let notePitch=null,lastPitch=null,slideOffset=0;
    // LFO and glide accumulators use 1/256 of a YM2151 key-fraction step.
    function resetLfo() {
      lfo.delta=lfo.depth;
      lfo.left=(lfo.shape===1?lfo.period:lfo.period>>1)||65536;
      lfo.offset=lfo.shape===2?lfo.depth:0;
    }
    function stepLfo() {
      if (!lfoEnabled || !lfo) return;
      if (lfoWait) {
        if (!--lfoWait) resetLfo();
        return;
      }
      if (lfo.shape===1) lfo.offset=lfo.delta;
      else lfo.offset+=lfo.delta;
      if (!--lfo.left) {
        lfo.left=lfo.period||65536;
        if (lfo.shape===0) lfo.offset=-lfo.offset;
        else lfo.delta=-lfo.delta;
      }
    }
    function pitchAt(at) {
      if (notePitch===null) return;
      const offset=slideOffset+(lfoEnabled && lfo?lfo.offset:0);
      const pitch=Math.max(0,Math.min(95*64+63,notePitch+Math.floor(offset/256)));
      if (pitch===lastPitch) return;
      const note=pitch>>6;
      event(at,0x28+ch,(Math.floor(note/12)<<4)|semitones[note%12]);
      event(at,0x30+ch,(pitch&63)<<2);
      lastPitch=pitch;
    }
    let tremolo=null,tremoloEnabled=false,tremoloTick=0,tremoloWait=0,lastAttenuation=0;
    function volumeOffset() {
      if (!tremoloEnabled || tremoloWait) return 0;
      const {shape,period,depth}=tremolo;
      const phase=tremoloTick%period,back=tremoloTick>=period;
      const step=shape===0?phase:shape===1?Number(back):back?period-phase:phase;
      const span=((shape===1?1:period)*depth)<<16>>16;
      return (((step*depth-Math.min(0,span))&65535)>>8);
    }
    function updateVolume(at) {
      const offset=volumeOffset();
      if (offset!==lastAttenuation) levels(at,true);
    }
    function advanceModulation(length,amount) {
      if (ch>=8 || (!amount && !lfoEnabled && !tremoloEnabled)) return;
      for(let n=1;n<=length;n++) {
        slideOffset+=amount;
        stepLfo();
        if (tremoloEnabled) {
          if (tremoloWait) tremoloWait--;
          else tremoloTick=(tremoloTick+1)%(2*tremolo.period);
        }
        if (n<length) {pitchAt(tick+n);updateVolume(tick+n);}
      }
    }
    const repeats=[];
    function byte() {
      if (pos>=track.length) throw Error('Truncated MDX track '+(ch+1)+'.');
      return track[pos++];
    }
    function word() {const value=byte()*256+byte();return value>=32768?value-65536:value;}
    function write(reg,value) {event(tick,reg,value);}
    function levels(at=tick,carriersOnly=false) {
      if (!patch) return;
      const mask=carriers[patch[1]&7];
      lastAttenuation=volumeOffset();
      for (let i=0;i<4;i++) {
        const attenuation=volume>=128 ? volume&127 : steps[volume];
        const carrier=Boolean(mask&(1<<i));
        if (carrier || !carriersOnly) event(at,0x60+8*i+ch,Math.min(127,(patch[7+i]&127)+(carrier?attenuation+lastAttenuation:0)));
      }
    }
    function setVoice(id) {
      const next=patches.get(id);
      if (!next) return;
      patch=next;
      write(0x20+ch,(pan<<6)|(patch[1]&63));
      for (let group=0;group<6;group++) {
        if (group===1) continue;
        for (let slot=0;slot<4;slot++) write(0x40+32*group+8*slot+ch,patch[3+group*4+slot]);
      }
      levels();
    }
    function off(at) {
      if (held && ch>=8) event(at,'stop',0,ch-8);
      else if (held) event(at,8,ch);
      held=false;
    }
    while (pos<track.length) {
      if (++operations>250000 || tick>1000000) throw Error('MDX exceeds the playback sequence limit.');
      const op=byte();
      if (op<128) {off(tick);if(ch<8) {pitchAt(tick);updateVolume(tick);}advanceModulation(op+1,0);tick+=op+1;continue;}
      if (op<224) {
        const length=byte()+1;
        const sounding=gate<=8 ? Math.max(1,Math.floor(length*gate/8)) : Math.max(1,length-(256-gate));
        if (ch>=8) {
          if (!pdxBytes) throw Error('PCM notes require a PDX bank.');
          const bankIndex=pcm8?pcmBank:0;
          if (bankIndex>=pdx.bankCount) throw Error('Missing PDX bank '+bankIndex+'.');
          const slot=bankIndex*pdxSlotsPerBank+op-128;
          if (!held && delay<sounding && samplesBySlot.has(slot)) {
            usedSlots.add(slot);
            // PCM8 reads these part settings at sample start, including after a tie.
            if (pcm8) {
              event(tick+delay,'rate',pcmRate,ch-8);
              // Fine attenuation selects the loudest coarse step at or below
              // the requested level. Beyond the quietest step MXDRVg mutes.
              const level=volume<128?volume:steps.findLastIndex(a=>a>=(volume&127));
              event(tick+delay,'volume',Math.max(0,level),ch-8,volume<128?steps[volume]:volume&127);
              event(tick+delay,'pan',level<0?0:pan,ch-8);
            }
            event(tick+delay,'sample',slot,ch-8);
            held=true;
          }
          if (!legato) off(tick+sounding);
          legato=false;
          tick+=length;
          continue;
        }
        notePitch=(op-128)*64+detune;
        slideOffset=0;
        if (lfoDelay && lfoEnabled && lfo && !held) {
          resetLfo();
          lfoWait=lfoDelay-1;
          if(lfoWait) lfo.offset=0;
        }
        if (lfoDelay && tremoloEnabled && !held) {tremoloTick=0;tremoloWait=lfoDelay-1;}
        updateVolume(tick);
        pitchAt(tick);
        if (!held && delay<sounding) {
          if (hardwareLfoSync) event(tick+delay,'lfoReset',0);
          event(tick+delay,8,ch|((patch?.[2]??0)&15)<<3);
          held=true;
        }
        if (!legato) off(tick+sounding);
        advanceModulation(length,glide);glide=0;
        legato=false;
        tick+=length;
        continue;
      }
      switch (op) {
        case 0xff: event(tick,-1,byte()); break;
        case 0xfe: write(byte(),byte());lastPitch=null;break;
        case 0xfd: {const id=byte();if(ch<8)setVoice(id);else pcmBank=id;break;}
        case 0xfc: pan=byte()&3;if(ch<8)write(0x20+ch,(pan<<6)|((patch?.[1]??0)&63));else if(!pcm8) event(tick,'pan',pan,ch-8);break;
        case 0xfb: volume=byte();if(volume>15 && volume<128)throw Error('Invalid MDX volume.');levels();break;
        case 0xfa: volume=volume>=128?Math.min(255,volume+1):Math.max(0,volume-1);levels();break;
        case 0xf9: volume=volume>=128?Math.max(128,volume-1):Math.min(15,volume+1);levels();break;
        case 0xf8: gate=byte();break;
        case 0xf7: legato=true;break;
        case 0xf6: {const count=byte();byte();repeats.push({remaining:count||256,start:pos});break;}
        case 0xf5: {
          const offset=word(),repeat=repeats.at(-1);
          if (!repeat || pos+offset!==repeat.start) throw Error('Invalid MDX repeat.');
          if (--repeat.remaining) pos=repeat.start;
          else repeats.pop();
          break;
        }
        case 0xf4: {
          const offset=word();
          const target=pos+offset;
          if (!repeats.length || target+2>track.length || track[target-1]!==0xf5) throw Error('Invalid MDX repeat exit.');
          if (repeats.at(-1).remaining===1) {pos=target+2;repeats.pop();}
          break;
        }
        case 0xf2: glide=word();break;
        case 0xf3: detune=word();break;
        case 0xf1: {if(byte())byte();pos=track.length;break;} // Play one pass of song loops.
        case 0xf0: delay=byte();break;
        case 0xef: {
          const target=byte();
          if (target>=16) throw Error('Invalid MDX sync target '+target+'.');
          yield {tick,target};
          break;
        }
        case 0xee:
          lastTick=Math.max(lastTick,tick);
          tick=yield {tick};
          break;
        case 0xed: {const noise=byte();if(ch<8)write(15,noise);else {
          if(noise>4)throw Error('Unsupported PCM rate F'+noise+'.');
          if (pcm8) pcmRate=noise;
          else event(tick,'rate',noise,ch-8);
        }break;}
        case 0xec: {
          const mode=byte();
          if (mode===0x80) lfoEnabled=false;
          else if (mode===0x81) {lfoEnabled=Boolean(lfo);if(lfo)resetLfo();lfoWait=0;}
          else {
            if (mode>7 || (mode&3)===3) throw Error('Unsupported MDX pitch LFO waveform '+mode+' on track '+(ch+1)+'.');
            const period=word()&65535,depth=word()*(mode>=4?256:1);
            lfo={shape:mode&3,period,depth};lfoEnabled=true;lfoWait=0;resetLfo();
          }
          break;
        }
        case 0xeb: {
          const mode=byte();
          if (mode===0x80) tremoloEnabled=false;
          else if (mode===0x81) tremoloEnabled=Boolean(tremolo);
          else {
            if (mode>2) throw Error('Unsupported MDX volume LFO waveform '+mode+' on track '+(ch+1)+'.');
            tremolo={shape:mode,period:(word()&65535)||65536,depth:word()};
            tremoloEnabled=true;
          }
          tremoloTick=0;tremoloWait=0;
          break;
        }
        case 0xe9: lfoDelay=byte();break;
        case 0xea: {
          const mode=byte();
          if (mode===0x80 || mode===0x81) write(0x38+ch,mode===0x81?sensitivity:0);
          else {
            hardwareLfoSync=Boolean(mode&0x40);
            write(0x1b,mode&3);write(0x18,byte());write(0x19,byte()|128);write(0x19,byte()&127);
            sensitivity=byte();write(0x38+ch,sensitivity);
          }
          break;
        }
        case 0xe7: {
          const sub=byte();
          if(sub!==1) throw Error('Unsupported MDX $E7 subcommand '+sub+' on track '+(ch+1)+'.');
          event(tick,'fade',byte());
          break;
        }
        case 0xe8: break; // Enabling PCM8 alone produces no sound.
        default: throw Error('Unsupported MDX command $'+op.toString(16).toUpperCase()+' on track '+(ch+1)+'.');
      }
    }
    off(tick);
    lastTick=Math.max(lastTick,tick);
  }
  // Parse independently up to the next sync instruction. MXDRV visits tracks
  // in channel order within a tick and latches at most one signal per target.
  const tracks=sequences.map((bytes,ch)=>{
    const reader=readTrack(ch,bytes);
    return {reader,sync:reader.next().value,pending:false,blocked:false};
  });
  while (true) {
    let ch=-1,tick=Infinity;
    for (const [index,track] of tracks.entries()) {
      if (!track.blocked && track.sync && track.sync.tick<tick) {
        ch=index;
        tick=track.sync.tick;
      }
    }
    if (ch<0) break;
    const track=tracks[ch];
    if (track.sync.target===undefined) {
      if (!track.pending) {
        track.blocked=true;
        continue;
      }
      track.pending=false;
    } else {
      const target=tracks[track.sync.target];
      if (target) {
        target.pending=true;
        if (target.blocked) {
          target.blocked=false;
          target.sync.tick=tick+Number(track.sync.target<ch);
        }
      }
    }
    track.sync=track.reader.next(tick).value;
  }
  events=trackEvents.flat();
  events.sort((a,b)=>a.tick-b.tick);
  let fadeEnded=false;
  if(events.some(e=>e.register==='fade')) {
    ({events,lastTick,fadeEnded}=applyFade(events,lastTick,pcm8));
  }
  const extendedNote=events.some(e=>e.register==='sample' && e.channel>0);
  const hasSidePan=events.some(e=>e.register==='pan' && (e.value===1 || e.value===2));
  const unityVolume=events.every(e=>e.register!=='volume' || e.value===15);
  const directPartP=!extendedNote && hasSidePan && unityVolume;
  const mixParts=pcm8 && usedSlots.size>0 && !directPartP;
  const stereo=mixParts && hasSidePan;
  if (mixParts) {
    const output=events.filter(e=>e.channel===undefined);
    const phrases=new Map();
    for(const mask of stereo?[1,2]:[3]) {
      for(const {tick,bytes} of mixPcm8(events,samplesBySlot,lastTick,mask)) {
        const id=phrases.size;
        if(id>=65536) throw Error('Too many PCM8 phrases.');
        phrases.set(id,bytes);
        output.push({tick,register:'sample',value:id,side:Number(mask===2)});
      }
    }
    events=output.sort((a,b)=>a.tick-b.tick);
    samplesBySlot.clear();usedSlots.clear();
    for(const [id,data] of phrases) {usedSlots.add(id);samplesBySlot.set(id,data);}
  }
  if (!extendedNote) events=events.filter(e=>e.channel===undefined || e.channel===0);
  return {events,lastTick,usedSlots,samplesBySlot,stereo,finishPcm:fadeEnded && !pcm8};
}

export function encodeMdxTimeline({events,lastTick,usedSlots,samplesBySlot,stereo,finishPcm}) {
  const hasPcm=usedSlots.size>0;
  const headerSize=hasPcm?256:64;
  const output=[],blocks=[],blockIds=new Map();
  const le32=n=>[n&255,n>>>8&255,n>>>16&255,n>>>24];
  let blockSize=0;
  for (const slot of usedSlots) {
    const data=samplesBySlot.get(slot);
    blockIds.set(slot,blockIds.size);
    blocks.push([0x67,0x66,4,...le32(data.length)],data);
    blockSize+=7+data.length;
    if (blockSize>16*1024*1024) throw Error('PDX samples exceed the playback size limit.');
  }
  const sides=stereo?[0,1]:[0];
  if (hasPcm) for(const side of sides) {
    output.push(0x90,side,0x17|(side<<7),0,1,0x91,side,4,1,0);
    if(stereo) output.push(0xb7,2|(side<<7),side+1);
  }
  let timer=200,tick=0,exact=0,samples=0;
  let byteRate=0,releaseLfo=Infinity;
  const ends=sides.map(()=>Infinity);
  const stopPcm=(side=0)=>{
    output.push(0x94,side,0xb7,side<<7,1);
    ends[side]=Infinity;
  };
  function rate(mode) {
    const hz=mode<2?4000000:8000000;
    const divider=[0,1,0,1,2][mode];
    const nextRate=hz/[1024,768,512][divider]/2;
    for(const side of sides) {
      if (ends[side]!==Infinity) ends[side]=samples+Math.ceil((ends[side]-samples)*byteRate/nextRate);
      le32(hz).forEach((v,i)=>output.push(0xb7,(8+i)|(side<<7),v));
      output.push(0xb7,12|(side<<7),divider,0x92,side,...le32(Math.round(nextRate)));
    }
    byteRate=nextRate;
  }
  if (hasPcm) rate(4);
  function waitUntil(frame) {
    let wait=frame-samples;
    while (wait>0) {
      const count=Math.min(65535,wait);
      output.push(0x61,count&255,count>>8);
      wait-=count;samples+=count;
    }
  }
  function advance(next) {
    exact+=(next-tick)*(256-timer)*1024*44100/clock;
    if (exact>44100*3600) throw Error('MDX exceeds the playback duration limit.');
    const frame=Math.round(exact);
    // ymfm clocks the shared LFO while rendering. Give its reset pulse one
    // VGM sample inside the existing wait so the MDX tick grid stays intact.
    let due;
    while ((due=Math.min(releaseLfo,...ends))<=frame) {
      waitUntil(due);
      if(releaseLfo===due) {output.push(0x54,1,0);releaseLfo=Infinity;}
      for(const side of sides) if(ends[side]===due) stopPcm(side);
    }
    waitUntil(frame);
    tick=next;
  }
  for (const e of events) {
    advance(e.tick);
    if (e.register===-1) timer=e.value;
    else if (e.register==='lfoReset') {
      output.push(0x54,1,2);
      releaseLfo=samples+1;
    }
    else if (e.register==='sample') {
      const side=e.side??0;
      stopPcm(side);
      output.push(0xb7,side<<7,2,0x95,side,blockIds.get(e.value)&255,blockIds.get(e.value)>>8,0);
      ends[side]=samples+Math.ceil(samplesBySlot.get(e.value).length*44100/byteRate);
    }
    else if (e.register==='stop') {if(ends[0]!==Infinity) stopPcm();}
    else if (e.register==='rate') {if(hasPcm) rate(e.value);}
    else if (e.register==='pan') {if(hasPcm) output.push(0xb7,2,[3,1,2,0][e.value]);}
    else if (typeof e.register==='number') {
      if (e.register===1) releaseLfo=Infinity;
      output.push(0x54,e.register,e.value);
    }
  }
  advance(lastTick);
  if(finishPcm && ends[0]!==Infinity) {
    // The sequencer has ended, but the single ADPCM transfer runs to completion.
    if(ends[0]>44100*3600) throw Error('MDX exceeds the playback duration limit.');
    waitUntil(ends[0]);
    stopPcm();
  }
  output.push(0x66);
  const result=new Uint8Array(headerSize+blockSize+output.length),view=new DataView(result.buffer);
  let at=headerSize;
  for (const block of blocks) {result.set(block,at);at+=block.length;}
  result.set(output,at);
  if (hasPcm) {view.setUint32(0x90,8000000|(stereo?0x40000000:0),true);result[0x94]=6;}
  result.set([86,103,109,32]);
  for (const [offset,value] of [[4,result.length-4],[8,hasPcm?0x171:0x150],[0x18,samples],[0x30,clock],[0x34,headerSize-0x34]])
    view.setUint32(offset,value,true);
  return result;
}
