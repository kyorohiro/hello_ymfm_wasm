// SPDX-License-Identifier: BSD-3-Clause
import {sonic3DAC,sonic3FM,sonic3PSG} from './sonic3_fm.js';

// $1C16 selects how IM1 treats the three host latches at $1C0A–0C.
// A retained request stays in RAM without being dispatched this frame.
export function sonic3HostAction(command,slot,id) {
  if(command===0xff) return 'hold';
  if(command===0x29) return slot===0 && id<0x32 && id!==0x2a?'hold':'drop';
  return 'dispatch';
}

// One music update per interrupt. The foreground DAC loop consumes requests
// separately, outside the interrupt handler.
export function sonic3Clock(song,options,{ym,psg,request}) {
  const state={frame:0,tempo:song.tempo,accumulator:song.tempo};
  const config={...options,onRequest:value=>{state.command=value;},onTempo:value=>{state.tempo=value;}};
  const slots=new Map();
  for(const track of song.tracks) {
    // The loader starts PSG at $1D60 even if a sixth FM header filled it.
    const slot=track.label==='DAC'?0:Number(track.label.at(-1))+(track.label.startsWith('PSG')?5:0);
    slots.set(slot,track);
  }
  const effects=new Map();
  const tracks=Array.from({length:9},(_,i)=>{
    const t=slots.get(i);
    if(!t) return null;
    if(i===0) return sonic3DAC(song,t,config,ym,request);
    // Keep advancing the score while the effect owns this physical channel.
    if(i<=5) return sonic3FM(song,t,config,(r,v,p)=>{if(!effects.has(t.label)) ym(r,v,p);});
    return sonic3PSG(song,t,{...config,writeNoise:psg},v=>{if(!effects.has(t.label)) psg(v);});
  });
  const pending=[],control={rev:0,continuation:0,alternate:false};
  // Folder IDs have the high bit set. The loader stores a zero-based ID for 1UP.
  const initialCommand=options.musicId===0xaa?0x29:0;
  function trigger(effect) {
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
      effects.set(track.state.label,track);
    }
  }
  function updateEffects() {
    for(const label of [...effects.keys()].sort()) {
      const slot=effects.get(label);
      slot.tick();
      if(slot.state.stopped) {
        effects.delete(label);
        tracks.find(t=>t?.state.label===label)?.restore();
      }
    }
  }
  function tick() {
    if(state.command===255) throw Error("Restore requires previous music state");
    state.frame++;
    if(effects.size) updateEffects();
    // Normal IM1 consumes three host latches after active SFX and before BGM.
    for(let i=0;i<3 && pending.length;i++) {
      const action=sonic3HostAction(state.command??initialCommand,i,pending[0].id);
      if(action==='hold') break;
      const effect=pending.shift();
      if(action==='dispatch') load(effect);
    }
    // The PSG loader reads the previous track via IX within this batch.
    control.lastPSG=undefined;
    const sum=state.accumulator+state.tempo;
    state.accumulator=sum&255;
    if(sum>255) for(const t of tracks) if(t) t.state.wait=(t.state.wait+1)&255;
    for(const t of tracks) {
      if(!t || t.state.stopped) continue;
      t.tick();
      if(t===tracks[0] && t.state.stopped) break;
    }
  }
  return {state,tracks,tick,effects,trigger,pending,dispatch:load};
}
