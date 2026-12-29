// SPDX-License-Identifier: BSD-3-Clause
import {startSonic3} from './sonic3_player.js';
import {reachable} from './instructions.js';
import {cursor, step} from './driver.js';

import {initDAC,triggerDAC,estimateSonic1Hold,estimateDACPause,estimateRestorePause} from './dac.js';
import {readVoice,initFM, commandFM, updateFM} from './fm.js';

import {initPSG,commandPSG,updatePSG} from './psg.js';

export function startClock(song, write = null, writePSG = null, {previousDAC = false} = {}) {
  if(song.profile==='sonic3') {
    if(!song.folder) throw Error('Open the Sonic 3 retail folder first.');
    return startSonic3(song,write,writePSG);
  }
  const sonic1=song.profile==='sonic1';
  if(sonic1 && ((song.psg && !song.psg.sonic1) || (song.dac && !song.dac.get(129)?.cycles)))
    throw Error('Expected Sonic 1 banks.');
  const output={ym:write,psg:writePSG};
  // Startup writes precede the first music update and do not count
  // toward that update's DAC pause. Only Sonic 2 sweeps unused addresses.
  if(write) {
    for(const code of [2,6,1,5,0,4]) write(0x28,code,0);
    if(sonic1) {
      for(let ch=0;ch<3;ch++) for(let op=0;op<4;op++)
        for(let port=0;port<2;port++) write(0x40+ch+4*op,127,port);
    } else for(let reg=0x30;reg<=0x8f;reg++) {
      write(reg,255,0);
      write(reg,255,1);
    }
  }
  if(writePSG) for(const mute of [0x9f,0xbf,0xdf,0xff]) writePSG(mute);
  const dac=initDAC(song,write);
  if(write) {
    // The unused sixth FM slot has channel code zero in DAC songs.
    const fm6=song.tracks.some(t=>t.label==='FM6');
    for(const code of [0,1,2,4,5,fm6?6:0]) write(0x28,code,0);
  }
  if(writePSG) {
    // Empty PSG slots have a zero latch. Preserve the observed data bytes.
    for(let i=1;i<=3;i++)
      writePSG(song.tracks.some(t=>t.label==='PSG'+i) ? 0x9f+32*(i-1) : 0x1f);
  }
  // Count writes for FM6 songs too when a jingle leaves a DAC tail.
  const counters=dac ?? {};
  counters.fmWrites=counters.psgWrites=0;
  if(write) {
    const ym=write,psg=writePSG;
    write=(...args)=>{ counters.fmWrites++; ym(...args); };
    if(psg) writePSG=value=>{ counters.psgWrites++; psg(value); };
  }
  return {
    song, write, writePSG, output, counters, effects:new Map(), specialFM4:null, specialBank:null, requests:[null,null,null], sfxPriority:0, oneUp:song.musicId===(sonic1?0x88:0x98), fadeFrames:0, dac, previousDAC, frame:0, ticks:0, tempo:song.tempo, accumulator:song.tempo,
    tracks:song.tracks.map(t=>({
      ...cursor(t), fm:write && initFM(t,sonic1), psg:writePSG && initPSG(t,song.psg,writePSG), divider:song.divider, wait:1, saved:0, last:null, event:null
    })),
    ended:false
  };
}

// Host transition model only. The player still halts at RESTORE without
// a previous song. Call after consuming the music command for this IRQ.
export function changeEffectMusic(clock,musicId) {
  clock.effects.clear();
  clock.specialBank=null;
  clock.specialFM4=null;
  clock.sfxPriority=0;
  clock.muteNoiseSlot=false;
  const oneUp=musicId===(clock.song.profile==='sonic1'?0x88:0x98);
  if(oneUp && !clock.oneUp) clock.savedRequests=clock.requests.slice();
  clock.oneUp=oneUp;
  if(!clock.oneUp) clock.savedRequests=null;
  clock.fadeFrames=0;
  clock.requests[2]=null;
}

export function restoreEffectMusic(clock) {
  if(!clock.savedRequests) throw Error('No saved SFX queue.');
  clock.requests=clock.savedRequests;
  clock.savedRequests=null;
  clock.oneUp=false;
  // Fade updates precede dispatch. The 121st update reopens SFX.
  clock.fadeFrames=121;
}

export function advanceEffectQueue(clock) {
  if(clock.fadeFrames) clock.fadeFrames--;
  const slot=clock.requests.findIndex(Boolean);
  if(slot>=0) {
    const {effect,bank,report}=clock.requests[slot];
    clock.requests[slot]=null;
    let name;
    try {
      name=triggerEffect(clock,effect,bank);
    } catch(error) {
      if(!report) throw error;
      report(null,error);
    }
    if(name!==undefined) report?.(name);
  }
}

// Keep the original track objects frozen, including loops and modulation.
export function startOneUp(clock,cue) {
  const sonic1=clock.song.profile==='sonic1';
  if(clock.ended || (clock.oneUp && !clock.saved) || sonic1!==(cue.profile==='sonic1') ||
     cue.musicId!==(sonic1?0x88:0x98))
    throw Error('1UP requires a playing BGM.');
  if(sonic1 && clock.oneUp) return;
  // The IRQ services the previous fade before dispatching the music request.
  if(clock.fadeFrames) {
    clock.fadeFrames--;
    updateFade(clock);
  }
  const phase=Math.max(0,clock.fadeFrames-1);
  if(sonic1) {
    // TempoWait runs before the host command saves the prior tracks.
    clock.accumulator=(clock.accumulator-1)&255;
    if(!clock.accumulator) {
      clock.accumulator=clock.tempo;
      for(const t of clock.tracks) t.wait=(t.wait+1)&255;
    }
  }
  const next=startClock(cue,clock.output.ym,clock.output.psg);
  if(sonic1) next.cueLoadPending=true;
  changeEffectMusic(clock,cue.musicId);
  const saved=clock.saved ?? {...clock,fadePhase:phase%3,fadeUnits:Math.floor(phase/3)};
  Object.assign(clock,next,{saved,tail:null,frame:clock.frame,requests:clock.requests});
}

function resumeBGM(clock) {
  const {saved,frame,dac}=clock;
  Object.assign(clock,saved,{frame,saved:null,oneUp:false,restore:false,dacBusHeld:false});
  restoreEffectMusic(clock);
  clock.fadeFrames+=saved.fadePhase;
  const attenuation=40-saved.fadeUnits;
  for(const t of clock.tracks) {
    if(t.stopped) continue;
    if(t.fm) {
      t.fm.key=false;
      t.fm.volume=(t.fm.volume+attenuation)&255;
      commandFM(clock.song,t,{op:0xef,raw:[0xef,t.fm.voiceId??0]},clock.write);
    }
    if(t.psg) {
      t.psg.write=clock.writePSG;
      if(clock.writePSG) commandPSG(t.psg,{op:0xf2,raw:[0xf2]});
      t.psg.volume=(t.psg.volume+attenuation)&255;
    }
  }
  // The DAC stream belongs to the running driver, not the frozen tracks.
  clock.tail=null;
  if(clock.dac) clock.dac.active=false;
  if(dac?.active) {
    if(clock.dac) {
      const {event,sample,index,remaining}=dac;
      Object.assign(clock.dac,{event,sample,index,remaining,active:true});
    } else {
      clock.tail=dac;
    }
    (clock.dac ?? clock.tail).pauseCycles=estimateRestorePause(clock.tracks);
  }
  if(clock.song.profile!=='sonic1') clock.write?.(0x2b,clock.tracks.some(t=>t.label==='FM6')?0:128,0);
}

function updateFade(clock) {
  if(!clock.fadeFrames || clock.fadeFrames>120 || clock.fadeFrames%3) return;
  for(const t of clock.tracks) {
    if(t.stopped) continue;
    if(t.fm) commandFM(clock.song,t,{op:0xe6,raw:[0xe6,255]},clock.write);
    if(t.psg) {
      const p=t.psg;
      p.volume=(p.volume-1)&255;
      if(!p.key || !clock.writePSG || (p.hold && p.fill && !p.gate)) continue;
      p.level=Math.min(15,p.volume);
      clock.writePSG(p.latch|16|p.level);
    }
  }
}

// One retail music update, excluding PAL compensation.
// No carry means TempoWait's increment cancels the track decrement.
export function advance(clock) {
  if(clock.song.profile==='sonic3') return clock.tick();
  if (clock.ended) return;
  if(clock.cueLoadPending) {
    clock.cueLoadPending=false;
    clock.frame++;
    clock.dacBusHeld=true;
    return;
  }
  clock.counters.fmWrites=clock.counters.psgWrites=0;
  if(clock.song.profile==='sonic1') {
    clock.dacBusHeld=false;
    clock.counters.commands=clock.counters.voiceLoads=0;
  }
  const stream=clock.dac ?? clock.tail;
  if(stream) stream.pauseCycles=0;
  advanceEffectQueue(clock);
  clock.frame++;
  updateFade(clock);
  if(clock.muteNoiseSlot) {
    clock.writePSG(0xdf);
    clock.writePSG(0xff);
    clock.muteNoiseSlot=false;
  }
  let carry;
  if(clock.song.profile==='sonic1') {
    // Song loading returns before track processing. Count down on frame 1.
    // Expiry delays duration counters only. Gate and modulation still run.
    clock.accumulator=(clock.accumulator-1)&255;
    carry=clock.accumulator!==0;
    if(!carry) clock.accumulator=clock.tempo;
  } else {
    const sum = clock.accumulator + clock.tempo;
    clock.accumulator = sum & 255;
    carry = sum >= 256;
  }
  if (carry) clock.ticks++;
  for(const track of clock.tracks) {
    const overridden=clock.effects.has(track.label) || (track.label==='FM4' && clock.specialFM4);
    if(track.psg) track.psg.write=overridden?silent:clock.writePSG;
    updateTrack(clock,track,carry,clock.song,overridden?silent:clock.write);
    // DAC dispatch has one fewer return address than FM/PSG. F2 pops
    // both addresses and returns from UpdateMusic for this frame.
    if(clock.song.profile==='sonic1' && track.label==='DAC' &&
       track.lastFrame===clock.frame && track.last.op===0xf2) {
      clock.dacBusHeld=true;
      clock.ended=!clock.requests.some(Boolean) && !clock.effects.size && !clock.specialFM4 && clock.tracks.every(t=>t.stopped);
      return;
    }
    if(clock.restore) {
      if(clock.saved) resumeBGM(clock);
      return;
    }
  }
  // SFX slots update after music, even on frames without a tempo carry.
  for(const label of slots) {
    const fx=clock.effects.get(label);
    if(!fx) continue;
    updateTrack(clock,fx,true,fx.song,clock.write);
    if(fx.stopped) releaseSlot(clock,label);
  }
  // Special FM4 runs after ordinary effects, even while inaudible.
  const special=clock.specialFM4;
  if(special) {
    const masked=clock.effects.has('FM4');
    updateTrack(clock,special,true,special.song,masked?silent:clock.write);
    if(special.stopped) {
      clock.specialFM4=null;
      if(!masked) restoreSlot(clock,'FM4');
    }
  }
  if(stream && clock.song.profile==='sonic1') stream.pauseCycles=estimateSonic1Hold(clock,carry);
  else if(stream?.active) stream.pauseCycles=estimateDACPause(clock,carry);
  clock.ended = !clock.requests.some(Boolean) && !clock.effects.size && !clock.specialFM4 && clock.tracks.every(t=>t.stopped);
}

function updateTrack(clock,track,carry,song,write) {
  if (track.stopped) return;
  if (carry) track.wait = (track.wait - 1) & 255;
  if (!carry || track.wait) {
    if (track.fm) updateFM(track,write,false);
    if (track.psg) updatePSG(track,false);
    return;
  }
  if (track.fm) track.fm.hold=false;
  if (track.psg) track.psg.hold=false;
  for (let budget=1024; ; budget--) {
    if (!budget) throw Error(track.label+' exceeded the per-tick instruction limit');
    const row = step(song,track);
    const {op,raw} = row;
    if(op>=0xe0 && song.profile==='sonic1') {
      clock.counters.commands++;
      if(op===0xef) clock.counters.voiceLoads++;
    }
    track.last = row;
    track.lastFrame = clock.frame;
    if (clock.dac && track.label==='DAC' && op===0xe0) write(0xb6,raw[1],1);
    if (track.fm) commandFM(song,track,row,write,clock.specialBank);
    if (track.psg) commandPSG(track.psg,row);
    if (op===0xed && song.profile==='sonic1') clock.pushPlaying=false;
    if (op === 0xe4) {
      clock.ended = true;
      clock.restore = true;
      // Restore only the shared output mode. Resuming the prior song
      // requires its saved tracks, which the standalone player lacks.
      // Sonic 1 retail E4 leaves the DAC enable register untouched.
      if(clock.dac && !clock.saved && song.profile!=='sonic1') {
        // The Z80 can still feed $2A after $2B disconnects the DAC.
        write(0x2b,clock.previousDAC ? 128 : 0,0);
      }
      return;
    }
    if (track.stopped) break;
    if (op < 0xe0) {
      if (op >= 128) track.event = op;
      const duration = op < 128 ? op : raw[1];
      if (duration !== undefined) track.saved = duration * track.divider & 255;
      track.wait = track.saved;
      if (clock.dac && !clock.fadeFrames && track.label==='DAC') triggerDAC(clock.dac,track.event);
      if (track.fm) updateFM(track,write,true);
      if (track.psg) updatePSG(track,true);
      break;
    }
    if (op === 0xe5) track.divider = raw[1];
    if (op === 0xea) {
      clock.tempo = raw[1];
      if(song.profile==='sonic1') clock.accumulator=clock.tempo;
    }
    if (op === 0xeb) for (const t of clock.tracks) t.divider = raw[1];
  }
}

const slots=['FM3','FM4','FM5','PSG1','PSG2','PSG3'];
const silent=()=>{};

// Host writes can replace a pending byte. UI callers use the first free slot.
export function queueEffect(clock,effect,bank,slot=clock.requests.indexOf(null),report) {
  if(clock.ended) throw Error('Start music before triggering an effect.');
  if(slot===-1) throw Error('All three SFX request slots are full.');
  if(!Number.isInteger(slot) || slot<0 || slot>2) throw Error('Invalid SFX request slot.');
  clock.requests[slot]={effect,bank,report};
  return slot;
}

// Only regular 68000 effects named with a retail ID enter priority arbitration.
function sonic1Priority(id) {
  if(id===0xa0) return 0x80; // does not replace the stored priority
  if(id===0xbf) return 0x7f;
  if(id===0xaa) return 0x68;
  if([0xae,0xb1,0xb3,0xc0].includes(id)) return 0x60;
  if(id>=0xa0 && id<=0xcf) return 0x70;
}

// One host request before the next interrupt. Priority is global across slots.
export function triggerEffect(clock,effect,bank) {
  if(clock.ended) throw Error('Start music before triggering an effect.');
  if(clock.oneUp || clock.fadeFrames) return null;
  const sonic1=clock.song.profile==='sonic1';
  if(sonic1!==(effect.profile==='sonic1')) throw Error('SFX driver mismatch.');
  const match=sonic1 ? /^([a-c][0-9a-f])\.sfx$/i.exec(effect.name) : /^([a-f][0-9a-f])(?:\.[0-9a-f]{4})?\.sfx$/i.exec(effect.name);
  const id=match && parseInt(match[1],16);
  const priority=sonic1 ? sonic1Priority(id) : clock.song.psg?.sfxPriority?.[id-0xa0];
  if(priority<clock.sfxPriority) return null;
  if(id===0xda && clock.skipGloop) {
    clock.skipGloop=false;
    if(priority<128) clock.sfxPriority=priority;
    return null;
  }
  if(sonic1 && id===0xa7 && clock.pushPlaying) return null;
  const spin=id===0xe0 && clock.frame<clock.spinUntil ? Math.min(11,clock.spinOffset+1) : 0;
  const ring=bank.ringLeft && id===0xb5;
  if(ring && !clock.ringRight) effect=bank.ringLeft;
  const song=sonic1?effect:{...bank,initialTL:clock.song.initialTL};
  const special=sonic1 && /^d0\.sfx$/i.test(effect.name);
  if(special && (effect.tracks.length!==1 || effect.tracks[0].label!=='FM4'))
    throw Error('D0.sfx requires one FM4 track.');
  const tracks=effect.tracks.map(t=>{
    if(spin) t={...t,transpose:(t.transpose+spin)<<24>>24};
    const fm=initFM(t,sonic1);
    if(fm) fm.effect=!special;
    if(fm && !clock.write) throw Error('FM output unavailable.');
    if(!fm && (!clock.song.psg || !clock.writePSG))
      throw Error(sonic1?'Open the Sonic 1 folder with PSG.lst for PSG effects.':'Open the music with Z80Drv_0925_Final.bin for PSG effects.');
    // Resolve shared references before overriding any music slot.
    const rows=reachable(song,t,65536);
    for(const {op,raw} of rows.values()) {
      if(op===0xef && fm) {
        if(!sonic1) {
          const region=bank.regionAt(effect.voice);
          Object.assign(song,{bytes:region.bytes,base:region.base,voice:effect.voice});
        }
        readVoice(song,raw[1]);
      }
      if(op===0xf5 && !fm && raw[1] && !clock.song.psg.envelopes[raw[1]])
        throw Error('Missing PSG envelope '+raw[1]);
      if([0xe4,0xea,0xeb].includes(op)) throw Error('Unsupported global command in SFX.');
    }
    const psg=initPSG({...t,envelope:0},clock.song.psg,clock.writePSG);
    if(sonic1 && psg) psg.latch=t.channel;
    return {...cursor(t),channel:t.channel,effectName:effect.name,song,fm,psg,divider:effect.divider,wait:1,saved:0,event:null};
  });
  if(special) {
    clock.specialFM4=tracks[0];
    clock.specialBank=effect;
    // Retail uses the last header channel byte ($04) for both PSG writes.
    if(clock.effects.has('PSG3')) {
      clock.writePSG(0x1f);
      clock.writePSG(0x3f);
    }
    return effect.name;
  }
  if(priority<128) clock.sfxPriority=priority;
  if(sonic1 && id===0xa7) clock.pushPlaying=true;
  if(id===0xda) clock.skipGloop=true;
  if(id===0xe0) {
    clock.spinUntil=clock.frame+60;
    clock.spinOffset=spin;
  }
  if(ring) clock.ringRight=!clock.ringRight;
  for(const track of tracks) {
    if(track.label==='PSG3' && (!sonic1 || track.channel===0xc0)) clock.muteNoiseSlot=true;
    clock.effects.set(track.label,track);
  }
  return effect.name;
}

function releaseSlot(clock,label) {
  clock.sfxPriority=0;
  clock.effects.delete(label);
  restoreSlot(clock,label);
}

function restoreSlot(clock,label) {
  const t=(label==='FM4' && clock.specialFM4) || clock.tracks.find(t=>t.label===label);
  if(t?.fm) {
    t.fm.key=false;
    if(t.fm.voice) commandFM(t.song??clock.song,t,{op:0xef,raw:[0xef,t.fm.voiceId]},clock.write);
  }
  if(t?.psg) {
    t.psg.key=false;
    t.psg.level=15;
    t.psg.write=clock.writePSG;
    if(t.psg.latch===0xe0) clock.writePSG(t.psg.noise);
  }
}
