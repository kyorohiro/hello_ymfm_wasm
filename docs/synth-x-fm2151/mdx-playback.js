// SPDX-License-Identifier: BSD-3-Clause
// MXDRV command layout: https://github.com/vampirefrog/mdxtools/blob/master/docs/MDX.md
import {mixPcm8} from './pcm8-mix.js';
import {readMdxLayout,readPdxLayout,pdxSlotsPerBank} from './mdx.js';
import {encodeMdxTimeline,mdxCommandChunks,repeatedEvents,fadePlaybackFrames,timelineTimerCounts,timerCountsToSamples} from './mdx-encoder.js';
export {encodeMdxTimeline};

const steps=[42,40,37,34,32,29,26,24,21,18,16,13,10,8,5,2];
const carriers=[8,8,8,8,12,14,14,15];
const semitones=[0,1,2,4,5,6,8,9,10,12,13,14];

// Fade timing and carrier TL changes measured with MXDRVg (REFERENCES.md).
function applyFade(events,lastTick,pcm8,voiceSelections) {
  const output=[],baseTL=new Map(),algorithms=new Uint8Array(8);
  const lastGain=new Map(),mutedParts=new Set();
  const selectionIndex=Array(8).fill(-1);
  let attenuation=0,interval=0,next=Infinity,refreshTick=null;
  function carrier(reg) {
    return carriers[algorithms[reg&7]] & (1<<((reg-0x60)>>3));
  }
  function currentLevel(reg,base,gain,force) {
    const effective=Math.min(127,gain+attenuation);
    if (!force && lastGain.get(reg)===effective) return;
    lastGain.set(reg,effective);
    return carrier(reg)?Math.min(127,base+attenuation):base;
  }
  function setLevel(reg,base,gain,force) {
    baseTL.set(reg,{base,gain});
    return currentLevel(reg,base,gain,force);
  }
  function refresh(onlyChannel) {
    if (refreshTick===null) return;
    for (const [reg,{base,gain}] of baseTL) {
      if (onlyChannel!==undefined && (reg&7)!==onlyChannel) continue;
      if (!carrier(reg)) continue;
      // The driver reads the selected voice's base TL even before loading its algorithm.
      const ch=reg&7,selections=voiceSelections[ch];
      let i=selectionIndex[ch];
      while (i+1<selections.length && selections[i+1].tick<=refreshTick) i++;
      selectionIndex[ch]=i;
      const slot=(reg-0x60)>>3;
      const selectedBase=i<0?base:Math.min(127,(selections[i].patch[7+slot]&127)+gain);
      const value=currentLevel(reg,selectedBase,gain,false);
      if (value!==undefined) output.push({tick:refreshTick,register:reg,value});
    }
    if (onlyChannel===undefined) refreshTick=null;
  }
  function advance(until) {
    if (refreshTick!==null && refreshTick<until) refresh();
    while (next<=until) {
      if (++attenuation===63) {
        for(let ch=0;ch<8;ch++) output.push({tick:next,register:8,value:ch});
        if(pcm8) output.push({tick:next,register:'stop',value:0,channel:0});
        return true;
      }
      refreshTick=next;
      next+=interval;
      if (refreshTick<until) refresh();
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
    } else if(e.levelSequence) {
      const levelSequence=e.levelSequence.map(word=>{
        let result=0;
        for (let slot=0;slot<4;slot++) {
          const base=(word>>>(8*slot))&127;
          result|=setLevel(e.register+8*slot,base,e.trackGain,true)<<(8*slot);
        }
        return result;
      });
      output.push({...e,levelSequence});
    } else if(e.operatorLevels) {
      const operatorLevels=[];
      e.operatorLevels.forEach((level,slot)=>{
        const value=setLevel(e.register+8*slot,level,e.trackGain,false);
        if (value!==undefined) operatorLevels[slot]=value;
      });
      if (operatorLevels.length) output.push({...e,operatorLevels});
    } else if(e.trackGain!==undefined) {
      const value=setLevel(e.register,e.value,e.trackGain,!e.carrierOnly);
      if (value!==undefined) output.push({...e,value});
    } else if(e.directTrack!==undefined) {
      // A later track writes after the target track's fade update on the same tick.
      if ((e.register&7)<e.directTrack) refresh(e.register&7);
      output.push(e);
    } else {
      if(e.register>=0x20 && e.register<0x28) algorithms[e.register&7]=e.value&7;
      output.push(e);
    }
  }
  if(attenuation<63) {advance(lastTick);refresh();}
  return {events:output,lastTick:Math.min(next,lastTick),fadeEnded:attenuation===63};
}

// Fine volume encodes the attenuation in the low seven bits (YURAYSAN, MXDRV data notes).
// https://w.atwiki.jp/mxdrv/pages/23.html
// Share the VGM timeline for OPM and ADPCM, with separate streams for split PCM8 output.
export function mdxPlayback(bytes,pdxBytes) {
  return encodeMdxTimeline(compileMdxTimeline(bytes,pdxBytes,null,Infinity,true));
}

// An idle ADPCM part may keep the song clock running with nested rest loops.
// Measure a trailing sequence only when every instruction up to track end is
// accounted for. Anything else goes through the normal interpreter.
function trailingRestTicks(track,start) {
  const loops=[];
  let ticks=0;
  for (let pos=start;pos<track.length;) {
    const op=track[pos++];
    if (op<128) ticks+=op+1;
    else if (op===0xf6 && pos+2<=track.length) {
      loops.push({count:track[pos]||256,body:pos+2,before:ticks});
      pos+=2;
    } else if (op===0xf5 && pos+2<=track.length) {
      const loop=loops.pop();
      const offset=track[pos]*256+track[pos+1]-65536;
      pos+=2;
      if (!loop || offset< -32768 || pos+offset!==loop.body) return null;
      ticks=loop.before+(ticks-loop.before)*loop.count;
    } else if (op===0xf1 && !loops.length && pos<track.length &&
               (!track[pos] || pos+1<track.length)) return ticks;
    else return null;
    // Keep timer-count arithmetic exact even at the slowest tempo.
    if (ticks>0xffffffff) return null;
  }
  return null;
}

export function compileMdxTimeline(bytes,pdxBytes,probe,throughTick=Infinity,packFmWrites=false) {
  const {bank,patches,sequences}=readMdxLayout(bytes);
  if (bank && !pdxBytes) throw Error('Select PDX '+bank+' for this song.');
  const pdx=pdxBytes ? readPdxLayout(pdxBytes) : {bankCount:0,samples:[]};
  const samplesBySlot=new Map(pdx.samples.map(s=>[s.slot,s.bytes]));
  const usedSlots=new Set();
  let events=[];
  const pcm8=sequences.length===16;
  // Several independent FM/PCM8 parts can each be inexpensive to expand.
  // Only elapsed track ticks earn extra instructions in the full linear render.
  // A zero-time loop cannot raise its budget by executing more commands.
  const songOperationLimit=packFmWrites && !probe && throughTick===Infinity ? 1000000 : 250000;
  let lastTick=0, operations=0,elapsedTrackTicks=0;
  let eventCount=0,randomSeed=0x1234;
  const trackEvents=sequences.map(()=>[]);
  const voiceSelections=Array.from({length:8},()=>[]);
  function* readTrack(ch,track) {
    let trackOperations=0,accountedTick=0;
    let checkedRestTail=false;
    function event(tick,register,value,channel,baseAttenuation) {
      if (++eventCount>500000) throw Error('MDX exceeds the playback event limit.');
      const entry={tick,register,value,channel,baseAttenuation};
      trackEvents[ch].push(entry);
      return entry;
    }
    let sensitivity=0,hardwareLfoSync=false,pcmBank=0,pcmRate=4;
    let pos=0,tick=0,volume=8,pan=3,patch,gate=8,detune=0,legato=false,held=false,delay=0;
    let pendingPatch=null,pendingPan=false;
    let glide=0,lfo=null,lfoEnabled=false,lfoDelay=0,lfoWait=0;
    let pendingKey=null; // Ticks remaining after a note ends, until another note replaces it.
    let pendingPcmNote=null;
    let notePitch=null,lastPitch=null,slideOffset=0;
    // LFO and glide accumulators use 1/256 of a YM2151 key-fraction step.
    function resetLfo() {
      lfo.delta=lfo.depth;
      lfo.left=lfo.shape===3 ? 1 : (lfo.shape===1?lfo.period:lfo.period>>1)||65536;
      lfo.offset=lfo.shape===2?lfo.depth:0;
    }
    function restartPitchDelay() {
      resetLfo();
      lfoWait=lfoDelay-1;
      if (lfoWait) lfo.offset=0;
    }
    function stepLfo(randomWord) {
      if (!lfoEnabled || !lfo) return;
      if (lfoWait) {
        if (!--lfoWait) resetLfo();
        return;
      }
      if (lfo.shape===3) {
        if (!--lfo.left) {
          lfo.offset=randomWord*lfo.depth;
          lfo.left=lfo.period||65536;
        }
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
      const keyCode=event(at,0x28+ch,(Math.floor(note/12)<<4)|semitones[note%12]);
      const fraction=(pitch&63)<<2;
      // KC and KF are adjacent writes on the same tick. A linear playback
      // timeline can retain the pair in one event and emit both in order.
      if (packFmWrites) keyCode.keyFraction=fraction;
      else event(at,0x30+ch,fraction);
      lastPitch=pitch;
    }
    let tremolo=null,tremoloEnabled=false,tremoloTick=0,tremoloWait=0,lastAttenuation=0;
    function restartTremoloDelay() {
      tremoloTick=0;
      tremoloWait=lfoDelay-1;
    }
    function volumeOffset() {
      if (!tremoloEnabled || tremoloWait) return 0;
      const {shape,period,depth}=tremolo;
      const phase=tremoloTick%period,back=tremoloTick>=period;
      const step=shape===0?phase:shape===1?Number(back):back?period-phase:phase;
      const span=((shape===1?1:period)*depth)<<16>>16;
      return (((step*depth-Math.min(0,span))&65535)>>8);
    }
    function attenuation() {
      return Math.min(127,(volume>=128 ? volume&127 : steps[volume])+volumeOffset());
    }
    function updateVolume(at) {
      if (patch && attenuation()!==lastAttenuation) levels(at,true);
    }
    let inSyncWait=false;
    function* advanceModulation(length,amount,pitchKeyDelay=0,restartAtKey=false,tremoloKeyDelay=null,voiceDelay=null) {
      if (voiceDelay===0) fmKeyOn(tick);
      if (!amount && !lfoEnabled && !tremoloEnabled) {
        if (voiceDelay>0) fmKeyOn(tick+voiceDelay);
        return;
      }
      for(let n=1;n<=length;n++) {
        slideOffset+=amount;
        if (n>=pitchKeyDelay) {
          let randomWord;
          if (lfoEnabled && lfo.shape===3 && !lfoWait && lfo.left===1)
            randomWord=yield {tick:tick+n,random:true,inSyncWait};
          stepLfo(randomWord);
          // The driver consumes this tick's random draw before key-on resets the LFO.
          if (restartAtKey && n===pitchKeyDelay && n<length) restartPitchDelay();
        }
        if (tremoloEnabled) {
          if (n===tremoloKeyDelay) restartTremoloDelay();
          else if (tremoloWait) tremoloWait--;
          else tremoloTick=(tremoloTick+1)%(2*tremolo.period);
        }
        if (n===voiceDelay) fmKeyOn(tick+n);
        if (n<length) {pitchAt(tick+n);updateVolume(tick+n);}
      }
    }
    const repeats=[];
    let outer;
    function loopState() {
      return JSON.stringify([sensitivity,hardwareLfoSync,pcmBank,pcmRate,volume,pan,pendingPan,patch?.[0],pendingPatch?.[0],gate,
        detune,legato,held,delay,pendingKey,pendingPcmNote,glide,lfo,lfoEnabled,lfoDelay,lfoWait,notePitch,lastPitch,slideOffset,
        tremolo,tremoloEnabled,tremoloTick,tremoloWait,lastAttenuation]);
    }
    function byte() {
      if (pos>=track.length) throw Error('Truncated MDX track '+(ch+1)+'.');
      return track[pos++];
    }
    function word() {const value=byte()*256+byte();return value>=32768?value-65536:value;}
    function write(reg,value) {event(tick,reg,value);}
    function levels(at=tick,carriersOnly=false) {
      if (!patch) return;
      const levelPatch=pendingPatch??patch;
      if (pendingPatch) carriersOnly=true;
      const mask=carriers[patch[1]&7];
      lastAttenuation=attenuation();
      const multipleOperators=!carriersOnly || (mask & (mask-1))!==0;
      const packAll=packFmWrites && !carriersOnly;
      const operatorLevels=packFmWrites && carriersOnly && multipleOperators ? [] : null;
      let word=0;
      for (let i=0;i<4;i++) {
        const carrier=Boolean(mask&(1<<i));
        if (!carrier && carriersOnly) continue;
        const level=Math.min(127,(levelPatch[7+i]&127)+(carrier?lastAttenuation:0));
        if (packAll) word|=level<<(8*i);
        else if (operatorLevels) operatorLevels[i]=level;
        else {
          const entry=event(at,0x60+8*i+ch,level);
          entry.trackGain=lastAttenuation;
          entry.carrierOnly=carriersOnly;
        }
      }
      // Slots omitted by a carrier-only update have no register write.
      if (packAll) {
        const previous=trackEvents[ch].at(-1);
        if (previous?.tick===at && previous.trackGain===lastAttenuation && previous.levelSequence?.length<16) {
          previous.levelSequence.push(word);
        } else {
          const entry=event(at,0x60+ch);
          entry.levelSequence=[word];
          entry.trackGain=lastAttenuation;
        }
      } else if (operatorLevels) {
        const entry=event(at,0x60+ch);
        entry.operatorLevels=operatorLevels;
        entry.trackGain=lastAttenuation;
      }
    }
    function applyPendingVoice(at) {
      const voice=pendingPatch??patch;
      if (pendingPatch || pendingPan) event(at,0x20+ch,(pan<<6)|((voice?.[1]??0)&63));
      pendingPan=false;
      if (!pendingPatch) return;
      patch=pendingPatch;
      pendingPatch=null;
      if (packFmWrites) event(at,'voiceOperators',ch).patch=patch;
      else for (let group=0;group<6;group++) {
        if (group===1) continue;
        for (let slot=0;slot<4;slot++) event(at,0x40+32*group+8*slot+ch,patch[3+group*4+slot]);
      }
      levels(at);
    }
    function pcmKeyOn(at,note) {
      const bankIndex=pcm8?pcmBank:0;
      if (bankIndex>=pdx.bankCount) throw Error('Missing PDX bank '+bankIndex+'.');
      const slot=bankIndex*pdxSlotsPerBank+note;
      if (samplesBySlot.has(slot)) {
        usedSlots.add(slot);
        if (pcm8) {
          event(at,'rate',pcmRate,ch-8);
          // Fine attenuation uses the loudest coarse step at or below the requested level.
          const level=volume<128?volume:steps.findLastIndex(a=>a>=(volume&127));
          event(at,'volume',Math.max(0,level),ch-8,volume<128?steps[volume]:volume&127);
          event(at,'pan',level<0?0:pan,ch-8);
        }
        event(at,'sample',slot,ch-8);
      }
      // An empty slot also keys the track until the next gate-off.
      held=true;
    }
    function advancePendingKey(length) {
      if (pendingKey===null) return;
      if (pendingKey>=length) {
        pendingKey-=length;
        return;
      }
      if (ch<8) fmKeyOn(tick+pendingKey);
      else if (!held) pcmKeyOn(tick+pendingKey,pendingPcmNote);
      pendingKey=null;
      pendingPcmNote=null;
    }
    function fmKeyOn(at) {
      applyPendingVoice(at);
      if (held) return;
      if (hardwareLfoSync) event(at,'lfoReset',0);
      event(at,8,ch|((patch?.[2]??0)&15)<<3);
      held=true;
    }
    function off(at) {
      if (held && ch>=8) event(at,'stop',0,ch-8);
      else if (held) event(at,8,ch);
      held=false;
    }
    while (pos<track.length) {
      if (tick>throughTick) {
        lastTick=Math.max(lastTick,tick);
        return;
      }
      elapsedTrackTicks+=tick-accountedTick;
      accountedTick=tick;
      if (++trackOperations>250000 || ++operations>Math.min(songOperationLimit,250000+elapsedTrackTicks) || tick>1000000) throw Error('MDX exceeds the playback sequence limit.');
      const op=byte();
      if (op<128) {
        const length=op+1;
        if (ch>=8) {
          advancePendingKey(length);
        } else {
          const wait=pendingKey;
          const keyDue=wait!==null && wait<length;
          const pitchDelay=lfoEnabled && lfoDelay ? wait??0 : 0;
          const restartPitch=keyDue && !held && lfoEnabled && lfoDelay;
          const tremoloKeyDelay=keyDue && !held && tremoloEnabled && lfoDelay ? wait : null;
          if (tremoloKeyDelay===0) restartTremoloDelay();
          if (restartPitch && wait===0) restartPitchDelay();
          pitchAt(tick);updateVolume(tick);
          yield* advanceModulation(length,0,pitchDelay,restartPitch,tremoloKeyDelay,keyDue?wait:null);
          if (wait!==null) pendingKey=keyDue?null:wait-length;
        }
        off(tick+length);
        tick+=length;
        continue;
      }
      if (op<224) {
        const length=byte()+1;
        const sounding=gate<=8 ? Math.max(1,Math.floor(length*gate/8)) : Math.max(1,length-(256-gate));
        if (ch>=8) {
          if (!pdxBytes) throw Error('PCM notes require a PDX bank.');
          if (!legato && sounding<=delay) off(tick+sounding);
          pendingKey=delay>=length ? delay-length : null;
          pendingPcmNote=pendingKey===null ? null : op-128;
          if (!held && delay<length) pcmKeyOn(tick+delay,op-128);
          if (!legato && delay<sounding) off(tick+sounding);
          legato=false;
          tick+=length;
          continue;
        }
        notePitch=(op-128)*64+detune;
        slideOffset=0;
        const pitchKeyDelay=lfoEnabled && lfoDelay ? delay : 0;
        const newKey=!held || (!legato && sounding<=delay);
        const restartPitch=lfoEnabled && lfoDelay && newKey;
        const tremoloKeyDelay=tremoloEnabled && lfoDelay && newKey && delay<length ? delay : null;
        if (restartPitch && !delay) restartPitchDelay();
        if (tremoloKeyDelay===0) restartTremoloDelay();
        updateVolume(tick);
        pitchAt(tick);
        if (!legato && sounding<=delay) off(tick+sounding);
        pendingKey=delay>=length ? delay-length : null;
        yield* advanceModulation(length,glide,pitchKeyDelay,restartPitch,tremoloKeyDelay,delay<length?delay:null);glide=0;
        if (!legato && delay<sounding) off(tick+sounding);
        legato=false;
        tick+=length;
        continue;
      }
      switch (op) {
        case 0xff: event(tick,-1,byte()); break;
        case 0xfe: {
          const reg=byte(),entry=event(tick,reg,byte());
          if ((reg>=0x60 && reg<0x80) || (reg>=0x20 && reg<0x28)) entry.directTrack=ch;
          lastPitch=null;
          break;
        }
        case 0xfd: {
          const id=byte();
          if (ch>=8) pcmBank=id;
          else if (patches.has(id)) {
            const selected=patches.get(id);
            if (patch && selected!==(pendingPatch??patch)) {
              const selections=voiceSelections[ch];
              if (selections.at(-1)?.tick===tick) selections.at(-1).patch=selected;
              else selections.push({tick,patch:selected});
            }
            pendingPatch=selected;
          }
          break;
        }
        case 0xfc:
          pan=byte()&3;
          if (ch>=8) {
            if (!pcm8) event(tick,'pan',pan,ch-8);
          } else pendingPan=true;
          break;
        case 0xfb: volume=byte();if(volume>15 && volume<128)throw Error('Invalid MDX volume.');break;
        case 0xfa: case 0xf9: {
          // Decode a bounded run of adjacent volume steps at the same tick.
          let step=op;
          for (let n=1;;n++) {
            const delta=step===0xfa ? 1 : -1;
            volume=volume>=128 ? Math.max(128,Math.min(255,volume+delta)) : Math.max(0,Math.min(15,volume-delta));
            if (!packFmWrites || n===16 || (track[pos]!==0xfa && track[pos]!==0xf9)) break;
            step=byte();
            if (++operations>Math.min(songOperationLimit,250000+elapsedTrackTicks)) throw Error('MDX exceeds the playback sequence limit.');
          }
          break;
        }
        case 0xf8: gate=byte();break;
        case 0xf7: legato=true;break;
        case 0xf6: {
          if (!checkedRestTail && ch===8 && !pcm8 && !held && pendingKey===null && !probe && throughTick===Infinity) {
            checkedRestTail=true;
            const duration=trailingRestTicks(track,pos-1);
            if (duration!==null) {
              tick+=duration;
              pos=track.length;
              break;
            }
          }
          const count=byte()||256;
          byte();
          const repeat={remaining:count,start:pos};
          if (probe && !repeats.length && count>=probe.minCount) {
            probe.largestCount=Math.max(probe.largestCount,count);
            if (outer) {
              if (probe.minCount===5 && probe.largestCount>5) throw new MultipleRepeats(probe.largestCount);
              throw unsupportedRepeat;
            }
            outer=repeat;
            repeat.remaining=probe.passes;
            repeat.boundaries=[];
            probe.loops.push({ch,count,boundaries:repeat.boundaries});
          }
          repeats.push(repeat);
          break;
        }
        case 0xf5: {
          const offset=word(),repeat=repeats.at(-1);
          if (!repeat || pos+offset!==repeat.start) throw Error('Invalid MDX repeat.');
          if (repeat===outer && repeat.remaining>1) {
            const state=loopState();
            if (repeat.state!==undefined && state!==repeat.state) throw unsupportedRepeat;
            repeat.state=state;
            repeat.boundaries.push(tick);
          }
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
          if (probe) throw needsFadeScan;
          const target=byte();
          if (target>=16) throw Error('Invalid MDX sync target '+target+'.');
          yield {tick,target};
          break;
        }
        case 0xee: {
          if (probe) throw needsFadeScan;
          lastTick=Math.max(lastTick,tick);
          if (ch<8 && (lfoEnabled || tremoloEnabled)) {
            // A sync wait suspends score commands, but the driver still clocks the LFO.
            inSyncWait=true;
            while (!(yield {tick,modulatedWait:true})) {
              if (tick>1000000) throw Error('MDX exceeds the playback sequence limit.');
              // The next tick clocks pitch once the key-on delay reaches zero.
              const deferPitch=lfoDelay && pendingKey>1;
              if (pendingKey===0 && !held && lfoDelay) {
                if (lfoEnabled) restartPitchDelay();
                if (tremoloEnabled) restartTremoloDelay();
              }
              advancePendingKey(1);
              pitchAt(tick);updateVolume(tick);
              yield* advanceModulation(1,0,deferPitch ? 2 : 0);
              tick++;
            }
            inSyncWait=false;
            break;
          }
          const advance=length=>{
            if (length>0) {
              updateVolume(tick);
              advancePendingKey(length);
            }
          };
          const resumed=yield {tick,advance};
          advance(Math.min(resumed,throughTick+1)-tick);
          tick=resumed;
          break;
        }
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
            if (mode>7) throw Error('Unsupported MDX pitch LFO waveform '+mode+' on track '+(ch+1)+'.');
            const period=word()&65535,depth=word()*(mode>=4?256:1);
            // A repeated score must not splice a fresh random sequence into a later pass.
            if (probe && (mode&3)===3) throw unsupportedRepeat;
            // The random multiply uses the signed low byte after coarse scaling.
            const randomDepth=(depth<<24)>>24;
            lfo={shape:mode&3,period,depth:(mode&3)===3 ? randomDepth : depth};lfoEnabled=true;lfoWait=0;resetLfo();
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
          const speed=byte();
          if (probe) {
            if (!outer || repeats.includes(outer)) {
              if (pcm8) throw needsFadeScan;
              throw new FadeInRepeat(tick+63*((speed>>1)+2));
            }
            probe.fadeTick=Math.min(probe.fadeTick??Infinity,tick);
          }
          event(tick,'fade',speed);
          break;
        }
        case 0xe8: break; // Enabling PCM8 alone produces no sound.
        default: throw Error('Unsupported MDX command $'+op.toString(16).toUpperCase()+' on track '+(ch+1)+'.');
      }
    }
    updateVolume(tick);
    if (probe && !outer) probe.otherEnds.push(tick);
    off(tick);
    if (probe?.parts) probe.parts[ch]={events:trackEvents[ch],lastTick:tick};
    lastTick=Math.max(lastTick,tick);
  }
  // Parse independently up to a sync instruction or shared random draw. MXDRV visits tracks
  // in channel order within a tick and latches at most one signal per target.
  const tracks=sequences.map((bytes,ch)=>{
    const reader=readTrack(ch,bytes);
    return {reader,sync:reader.next().value,pending:false,blocked:false};
  });
  while (true) {
    let ch=-1,tick=Infinity;
    // Poll modulated waits only while another part can still advance the song.
    let horizon=lastTick;
    for (const track of tracks) {
      if (!track.blocked && track.sync && !track.sync.inSyncWait && (!track.sync.modulatedWait || track.pending))
        horizon=Math.max(horizon,track.sync.tick+1);
    }
    for (const [index,track] of tracks.entries()) {
      if (track.sync?.modulatedWait && !track.pending &&
          (track.sync.tick>=horizon || track.sync.tick>throughTick)) continue;
      if (!track.blocked && track.sync && track.sync.tick<tick) {
        ch=index;
        tick=track.sync.tick;
      }
    }
    if (ch<0) break;
    const track=tracks[ch];
    if (track.sync.modulatedWait) {
      const signalled=track.pending;
      track.pending=false;
      track.sync=track.reader.next(signalled).value;
      continue;
    }
    if (track.sync.random) {
      // All FM parts draw from one driver seed, in tick and channel order.
      const next=randomSeed*0xc549+12;
      randomSeed=next&0xffff;
      const signedWord=(next>>>8)<<16>>16;
      track.sync=track.reader.next(signedWord).value;
      continue;
    }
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
  // A part can stay blocked until the song ends while its delayed key-on still takes effect.
  for (const track of tracks) {
    if (track.blocked && track.sync.advance) track.sync.advance(Math.min(lastTick,throughTick+1)-track.sync.tick);
  }
  events=trackEvents.flat();
  if (Number.isFinite(throughTick)) {
    events=events.filter(e=>e.tick<=throughTick);
    lastTick=Math.min(lastTick,throughTick);
  }
  events.sort((a,b)=>a.tick-b.tick);
  let fadeEnded=false;
  if(events.some(e=>e.register==='fade')) {
    ({events,lastTick,fadeEnded}=applyFade(events,lastTick,pcm8,voiceSelections));
  }
  const extendedNote=events.some(e=>e.register==='sample' && e.channel>0);
  const hasSidePan=events.some(e=>e.register==='pan' && (e.value===1 || e.value===2));
  const unityVolume=events.every(e=>e.register!=='volume' || e.value===15);
  const directPartP=!extendedNote && hasSidePan && unityVolume;
  const mixParts=pcm8 && usedSlots.size>0 && !directPartP;
  const stereo=mixParts && hasSidePan;
  if (mixParts) {
    const outputs=(stereo?[1,2]:[3]).map(mask=>mixPcm8(events,samplesBySlot,lastTick,mask));
    if (probe && probe.loops.length) {
      const boundary=Math.max(...probe.loops.map(loop=>loop.boundaries[0]));
      const [a,b]=probe.loops[0].boundaries;
      if (!(b>a) || !Number.isFinite(boundary)) throw unsupportedRepeat;
      probe.pcmCut=findPcmRepeatCut(outputs,boundary,b-a,lastTick);
      if (probe.pcmCut===null) {
        if (probe.fadeTick!==undefined) throw needsFadeScan;
        // Keep source sample IDs and timed part writes. A continuous phrase
        // must be mixed across the original number of passes before encoding.
        return {events,lastTick,usedSlots,samplesBySlot,stereo,finishPcm:false};
      }
    }
    return {...mixedTimeline(events.filter(e=>e.channel===undefined),outputs,lastTick,stereo),fadeEnded};
  }
  if (!extendedNote) events=events.filter(e=>e.channel===undefined || e.channel===0);
  return {events,lastTick,usedSlots,samplesBySlot,stereo,mixParts,fadeEnded,finishPcm:fadeEnded && !pcm8};
}

function mixedTimeline(output,outputs,lastTick,stereo) {
  const phrases=new Map();
  for(const [side,parts] of outputs.entries()) {
    for(const {tick,bytes} of parts) {
      const id=phrases.size;
      if(id>=65536) throw Error('Too many PCM8 phrases.');
      phrases.set(id,bytes);
      output.push({tick,register:'sample',value:id,side});
    }
  }
  return {events:output.sort((a,b)=>a.tick-b.tick),lastTick,usedSlots:new Set(phrases.keys()),
    samplesBySlot:phrases,stereo,mixParts:true,finishPcm:false};
}

// A long repeat may be shortened only if its interpreter state recurs at the
// same instruction. A separate four-pass run checks the combined track cut.
const unsupportedRepeat=Symbol('unverified repeat');
const needsFadeScan=Symbol('check original timeline for fade');

class FadeInRepeat {
  constructor(endTick) {this.endTick=endTick;}
}

function prepareFadedPrefix(bytes,bank,endTick,limitError) {
  // Re-read original repeat counters and exits on every pass. A later fade
  // can move the end, so only accept a prefix that reached attenuation 63.
  for (;;) {
    const throughTick=Math.min(endTick,1000000);
    const timeline=compileMdxTimeline(bytes,bank,null,throughTick);
    if (timeline.fadeEnded) return {bytes:encodeMdxTimeline(timeline)};
    if (throughTick===1000000 || timeline.lastTick<throughTick) throw limitError;
    endTick=throughTick*2;
  }
}

// Find matching rests inside two consecutive passes. A tied note may cross
// the MDX repeat instruction: keep that entire phrase on one side of the cut.
function findPcmRepeatCut(outputs,start,period,lastTick) {
  function cursor(parts) {
    let index=0;
    return tick=>{
      // endTick is exclusive: a new phrase may start on this same tick.
      while (index<parts.length && parts[index].endTick<=tick) index++;
      const phrase=parts[index];
      if (!phrase) return {idle:true,next:Infinity};
      if (tick<=phrase.tick) return {idle:true,next:phrase.tick+1};
      return {idle:false,next:Math.ceil(phrase.endTick)};
    };
  }
  const passes=outputs.map(parts=>[cursor(parts),cursor(parts)]);
  const rests=[];
  for (let cut=start;cut<start+period && cut+period<=lastTick;) {
    let next=Infinity,allIdle=true;
    for (const [side,[first,second]] of passes.entries()) {
      const a=first(cut),b=second(cut+period);
      if (a.idle && b.idle) rests[side]??=cut;
      else allIdle=false;
      next=Math.min(next,a.next,b.next-period);
    }
    if (allIdle) return cut;
    cut=next;
  }
  // Left and right keep playing over the shared splice. Each side still
  // needs its own matching rest, checked against the four-pass mix below.
  if (outputs.every((_,side)=>rests[side]!==undefined)) return Math.max(...rests);
  return null;
}

class MultipleRepeats {
  constructor(largestCount) {this.largestCount=largestCount;}
}

function prepareRepeatedScore(bytes,bank) {
  try {return verifyRepeatedScore(bytes,bank,5);}
  catch (reason) {
    if (!(reason instanceof MultipleRepeats)) throw reason;
    // Expand short musical phrases normally and verify the longer song loop.
    return verifyRepeatedScore(bytes,bank,reason.largestCount);
  }
}

function independentRepeats(bytes,bank,minCount,probe,timeline) {
  // PCM8 mixing, sync, fades and shared random draws need a joint timeline.
  if (probe.parts.length!==9 || probe.fadeTick!==undefined) throw unsupportedRepeat;
  const check={passes:4,minCount,largestCount:0,loops:[],otherEnds:[],parts:[]};
  compileMdxTimeline(bytes,bank,check);
  const parts=[];
  let lastTick=0,byteBound=mdxCommandChunks(timeline).next().value.length+4;
  for (const [ch,part] of probe.parts.entries()) {
    const loop=probe.loops.find(loop=>loop.ch===ch);
    const start=loop?.boundaries[0]??0;
    const period=loop ? loop.boundaries[1]-start : 0;
    if (loop && !(period>0)) throw unsupportedRepeat;
    const extra=loop ? loop.count-3 : 0;
    part.events.sort((a,b)=>a.tick-b.tick);
    const plan={timeline:part,start,period,extra};
    const expected=repeatedEvents({...plan,extra:loop ? 1 : 0});
    const control=check.parts[ch];
    if (control.lastTick!==part.lastTick+period) throw unsupportedRepeat;
    for (const actual of control.events.sort((a,b)=>a.tick-b.tick)) {
      const e=expected.next().value;
      if (!e || e.tick!==actual.tick || e.register!==actual.register || e.value!==actual.value ||
          e.channel!==actual.channel) throw unsupportedRepeat;
    }
    if (!expected.next().done) throw unsupportedRepeat;
    for (const e of part.events) {
      const copies=e.tick>=start && e.tick<start+period ? extra+1 : 1;
      // Includes a wait per event plus any automatic DMA stop or LFO release.
      const cost=e.register==='rate' || e.register==='sample' ? 24 :
        e.register==='lfoReset' ? 12 : e.register==='stop' ? 8 : 6;
      byteBound+=copies*cost;
    }
    lastTick=Math.max(lastTick,part.lastTick+extra*period);
    parts.push(plan);
  }
  if (byteBound>64*1024*1024) throw unsupportedRepeat;
  const tempos=parts.map(part=>({...part,timeline:{events:part.timeline.events.filter(e=>e.register===-1)}}));
  const frames=Math.round(timerCountsToSamples(timelineTimerCounts({events:repeatedEvents({parts:tempos}),lastTick})));
  if (frames>44100*86400 || byteBound+3*Math.ceil(frames/65535)>64*1024*1024) throw unsupportedRepeat;
  return streamTimeline({parts,timeline:{...timeline,events:[],lastTick},start:0,period:0,extra:0,frames});
}

function verifyRepeatedScore(bytes,bank,minCount) {
  const probe={passes:3,minCount,largestCount:0,loops:[],otherEnds:[],parts:[]};
  const timeline=compileMdxTimeline(bytes,bank,probe);
  if (!probe.loops.length) throw unsupportedRepeat;
  const {count,boundaries}=probe.loops[0];
  const period=boundaries[1]-boundaries[0];
  const boundary=Math.max(...probe.loops.map(loop=>loop.boundaries[0]));
  const start=probe.pcmCut??boundary;
  if (probe.loops.some(loop=>loop.boundaries[1]-loop.boundaries[0]!==period))
    return independentRepeats(bytes,bank,minCount,probe,timeline);
  if (!(period>0) || probe.fadeTick<start+period || probe.otherEnds.some(tick=>tick>=boundary) ||
      probe.loops.some(loop=>loop.count!==count || loop.boundaries.length!==2 ||
        loop.boundaries[1]-loop.boundaries[0]!==period || boundary-loop.boundaries[0]>=period)) throw unsupportedRepeat;

  const events=timeline.events;
  // A rest-only pass has an empty event range but still advances Timer B.
  let first=events.findIndex(e=>e.tick>=start);
  if (first<0) first=events.length;
  let end=events.findIndex(e=>e.tick>=start+period);
  if (end<0) end=events.length;
  if (first===end && timeline.usedSlots.size) throw unsupportedRepeat;
  const extra=count-3;
  const expandedEvents=events.length+(end-first)*extra;
  if (expandedEvents>3000000 && (timeline.mixParts || probe.pcmCut===null)) throw unsupportedRepeat;
  const controlProbe={passes:4,minCount,largestCount:0,loops:[],otherEnds:[]};
  const control=compileMdxTimeline(bytes,bank,controlProbe);
  if (controlProbe.pcmCut!==probe.pcmCut) throw unsupportedRepeat;
  if (control.fadeEnded!==timeline.fadeEnded || control.stereo!==timeline.stereo || control.mixParts!==timeline.mixParts ||
      control.lastTick!==timeline.lastTick+period || control.events.length!==events.length+end-first) throw unsupportedRepeat;
  for (const [i,actual] of control.events.entries()) {
    const expected=events[i<end?i:i-(end-first)];
    if (actual.tick!==expected.tick+(i<end?0:period) || actual.register!==expected.register ||
        actual.side!==expected.side || actual.channel!==expected.channel) throw unsupportedRepeat;
    if (actual.register==='sample' && timeline.mixParts) {
      // Mixed phrases get sequential IDs, which shift in the four-pass run.
      const phrase=timeline.samplesBySlot.get(expected.value);
      const comparison=control.samplesBySlot.get(actual.value);
      if (phrase.length!==comparison.length || !phrase.every((byte,j)=>byte===comparison[j])) throw unsupportedRepeat;
    } else if (actual.value!==expected.value) throw unsupportedRepeat;
  }
  // The verified extra pass includes the tempo carried across the splice.
  // Subtract integer timer counts before rounding the complete song to frames.
  const three=timelineTimerCounts(timeline);
  const perPass=timelineTimerCounts(control)-three;
  const frames=Math.round(timerCountsToSamples(three+extra*perPass));
  const repeat={timeline,start,period,extra,frames};
  repeat.frames=fadePlaybackFrames(repeat,frames);
  if (repeat.frames>44100*86400) throw unsupportedRepeat;
  if (expandedEvents>3000000) {
    // Include the actual encoder header, PDX blocks and stream setup once.
    let bytes=mdxCommandChunks(timeline).next().value.length+1+3*(1+Math.ceil(repeat.frames/65535));
    for (let i=0;i<events.length;i++) {
      const e=events[i],copies=i>=first && i<end ? extra+1 : 1;
      const wait=i===0 || i===first || e.tick!==events[i-1].tick ? 3 : 0;
      // A sample can stop its predecessor, start DMA, then split a wait
      // and emit a second stop when DMA completes. LFO release also splits a wait.
      let writes;
      switch (e.register) {
        case 'sample': writes=13+3+5; break;
        case 'rate': writes=timeline.usedSlots.size ? 21 : 0; break;
        case 'stop': writes=5; break;
        case 'lfoReset': writes=9; break;
        case -1: writes=0; break;
        default: writes=3;
      }
      bytes+=(wait+writes)*copies;
    }
    // Same byte ceiling as importing a VGM through the song player.
    if (bytes>64*1024*1024) throw unsupportedRepeat;
  }
  if (probe.pcmCut===null) {
    if (frames>44100*3600) throw unsupportedRepeat;
    const lastTick=timeline.lastTick+period*extra;
    const output=[];
    for (const e of repeatedEvents(repeat)) if (e.channel===undefined) output.push(e);
    const outputs=(timeline.stereo?[1,2]:[3]).map(mask=>
      mixPcm8(repeatedEvents(repeat),timeline.samplesBySlot,lastTick,mask));
    return {bytes:encodeMdxTimeline(mixedTimeline(output,outputs,lastTick,timeline.stereo))};
  }
  return streamTimeline(repeat);
}

function streamTimeline(repeat) {
  const header=mdxCommandChunks(repeat.timeline).next().value;
  new DataView(header.buffer).setUint32(0x18,repeat.frames,true);
  return {bytes:header,repeat};
}

export async function prepareMdxPlayback(bytes,bank) {
  let timeline;
  try {
    timeline=compileMdxTimeline(bytes,bank,null,Infinity,true);
    return {bytes:encodeMdxTimeline(timeline)};
  }
  catch (error) {
    if (!/^MDX exceeds the playback (sequence|event|duration) limit\.$/.test(error.message) &&
        error.message!=='PCM8 mix exceeds 16 MiB of ADPCM.' && error.message!=='Too many PCM8 phrases.') throw error;
    try {return prepareRepeatedScore(bytes,bank);}
    catch (reason) {
      // The interpreter already reached the end within its normal budgets.
      // Different repeats need no shared splice when only the VGM duration
      // exceeded the eager encoder limit. Keep the compact plan if verified.
      if (timeline && error.message==='MDX exceeds the playback duration limit.') {
        const repeat={timeline,start:0,period:0,extra:0,
          frames:Math.round(timerCountsToSamples(timelineTimerCounts(timeline)))};
        repeat.frames=fadePlaybackFrames(repeat,repeat.frames);
        if (repeat.frames>44100*86400) {
          const hours=(repeat.frames/(44100*3600)).toFixed(2);
          throw Error(`MDX exceeds the playback duration limit (24 hours; score: ${hours} hours).`);
        }
        return streamTimeline(repeat);
      }
      if (reason instanceof FadeInRepeat) return prepareFadedPrefix(bytes,bank,reason.endTick,error);
      if (reason===needsFadeScan || reason===unsupportedRepeat) {
        // This byte pair is only a quick rejection test. The scheduler must
        // actually execute the fade and reach silence with the original counts.
        const {sequences}=readMdxLayout(bytes);
        if ((reason===needsFadeScan || sequences.length===16) &&
            sequences.some(track=>track.some((op,i)=>op===0xe7 && track[i+1]===1)))
          return prepareFadedPrefix(bytes,bank,63*2,error);
      } else throw reason;
      throw error;
    }
  }
}
