// SPDX-License-Identifier: BSD-3-Clause
import {sonic3DAC,sonic3FM,sonic3PSG} from './sonic3_fm.js';

// $1C16 selects how IM1 treats the three host latches at $1C0A–0C.
// A retained request stays in RAM without being dispatched this frame.
export function sonic3HostAction(command,slot,id) {
  if(command===0xff) return 'hold';
  if(command===0x29) return slot===0 && id<0x32 && id!==0x2a?'hold':'drop';
  return 'dispatch';
}

// Knuckles routes host request $DC to music before the SFX lookup.
export function isStaffRollRequest(id,knuckles) {
  return !!knuckles && id===0xdc;
}

// One music update per interrupt. The foreground DAC loop consumes requests
// separately, outside the interrupt handler.
export function sonic3Clock(song,options,{ym,psg,request}) {
  const state={frame:0,tempo:song.tempo,accumulator:song.tempo};
  let cue,queued,backupPSG;
  const config={...options,onRequest:value=>{state.command=value;},onTempo:value=>{state.tempo=value;}};
  const slots=new Map();
  for(const track of song.tracks) {
    // The loader starts PSG at $1D60 even if a sixth FM header filled it.
    const slot=track.label==='DAC'?0:Number(track.label.at(-1))+(track.label.startsWith('PSG')?5:0);
    slots.set(slot,track);
  }
  // Fade and effects share one override bit per PSG slot. Ending either
  // clears it even if the other is still active.
  const effects=new Map(),psgOverride=new Set();
  const tracks=Array.from({length:9},(_,i)=>{
    const t=slots.get(i);
    if(!t) return null;
    if(i===0) return sonic3DAC(song,t,config,(r,v,p)=>{if(!state.fadeFrames || r===0x27) ym(r,v,p);},id=>{if(!state.fadeFrames) request(id);});
    // Keep advancing the score while the effect owns this physical channel.
    if(i<=5) return sonic3FM(song,t,config,(r,v,p)=>{if(!effects.has(t.label)) ym(r,v,p);});
    return sonic3PSG(song,t,{...config,overridden:()=>psgOverride.has(t.label),writeNoise:psg},v=>{if(!psgOverride.has(t.label)) psg(v);});
  });
  const pending=[],control={rev:0,continuation:0,alternate:!!options.musicId};
  // Folder IDs have the high bit set. The loader stores a zero-based ID for 1UP.
  const initialCommand=options.musicId===0xaa?0x29:0;
  function interrupt() {
    if(cue || queued || state.fadeFrames || initialCommand || state.command===255) return false;
    const jingle=options.songs?.get(0xaa);
    if(!jingle) throw Error('Missing Sonic 3 1-Up');
    queued=sonic3Clock(jingle,{...options,musicId:0xaa},{ym,psg,request});
    queued.state.accumulator=0;
    return true;
  }
  function trigger(effect) {
    if(isStaffRollRequest(effect.id,song.knuckles ?? options.knuckles)) throw Error('$DC selects Staff Roll. Choose song 33 in Files.');
    if(queued || (cue && cue.state.command!==255)) return false;
    const action=sonic3HostAction(state.command??initialCommand,pending.length,effect.id);
    if(action==='drop') return false;
    if(pending.length>=8) throw Error('SFX preview queue is full.');
    pending.push(effect);
    return true;
  }
  function load(effect) {
    if(effect.id===0x33) {
      if(control.alternate && effect.alternate) effect=effect.alternate;
      control.alternate=!control.alternate;
    }
    if(effect.id>=0xbc) {
      if(control.continuous===effect.id) {
        control.continuation=effect.count;
        return;
      }
      control.continuous=effect.id;
      control.continuation=0;
    } else if(effect.id!==0xab) control.rev=0;
    for(const track of effect.start({ym,psg},control)) {
      track.effectName=effect.effectName;
      if(track.state.label.startsWith("PSG")) psgOverride.add(track.state.label);
      effects.set(track.state.label,track);
    }
  }
  function updateEffects() {
    for(const label of [...effects.keys()].sort()) {
      const slot=effects.get(label);
      slot.tick();
      if(slot.state.stopped) {
        effects.delete(label);
        psgOverride.delete(label);
        tracks.find(t=>t?.state.label===label)?.restore();
      }
    }
  }
  function advanceCue() {
    cue.tick();
    if(cue.state.command!==255 && cue.tracks.every(t=>!t || t.state.stopped))
      throw Error('1UP ended without a music restore request. Check the edited sequence.');
  }
  function tick() {
    if(state.command===255) throw Error("Restore requires previous music state");
    state.frame++;
    if(effects.size) updateEffects();
    if(cue && cue.state.command!==255) {
      advanceCue();
      return;
    }
    const restoring=!!cue;
    const finalFadeStep=state.fadeFrames===1;
    if(cue) {
      // The IM1 tempo update precedes restore. Only tempo, not phase, was saved.
      state.accumulator=(cue.state.accumulator+cue.state.tempo)&255;
      cue=null;
      state.oneUp=false;
      state.fadeFrames=128;
      for(const label of ["PSG1","PSG2","PSG3"]) psgOverride.add(label);
      backupPSG=tracks[7]?191:undefined;
      control.alternate=true;
      for(const t of tracks) if(t?.state.stopped) {
        t.state.stopped=false;
        t.state.pc=t.state.resumePc;
      }
      for(const t of tracks.slice(1,6)) t?.resumeFM();
    } else {
      const sum=state.accumulator+state.tempo;
      state.accumulator=sum&255;
      if(sum>255) for(const t of tracks) if(t) t.state.wait=(t.state.wait+1)&255;
      if(finalFadeStep) psgOverride.clear();
      if(state.fadeFrames && !(--state.fadeFrames%2)) {
        for(const t of tracks.slice(1,6)) if(t) {
          t.state.volume=(t.state.volume-1)&255;
          t.levels();
        }
      }
      if(queued) {
        cue=queued;
        queued=null;
        effects.clear();
        psgOverride.clear();
        pending.length=0;
        state.oneUp=true;
        ym(0xb6,192,1);
        advanceCue();
        return;
      }
    }
    // IX points past the effects to the backed-up PSG2, or past the FM
    // slots to PSG1 on fade steps. The final step leaves IX at DAC.
    if(!restoring && !finalFadeStep && pending.length) {
      const fadeStep=state.fadeFrames && !(state.fadeFrames%2);
      control.lastPSG=fadeStep ? (tracks[6]?159:undefined) : backupPSG;
    }
    // The restore interrupt retains all three latches until the next scan.
    for(let i=0;!restoring && i<3 && pending.length;i++) {
      const action=sonic3HostAction(state.command??initialCommand,i,pending[0].id);
      if(action==='hold') break;
      const effect=pending.shift();
      if(action==='dispatch') load(effect);
    }
    // The PSG loader reads the previous track via IX within this batch.
    control.lastPSG=undefined;
    for(const t of tracks) {
      if(!t || t.state.stopped) continue;
      t.tick();
      if(t===tracks[0] && t.state.stopped) break;
    }
  }
  return {state,tracks,tick,effects,trigger,pending,dispatch:load,interrupt,get active(){return cue??this;}};
}
