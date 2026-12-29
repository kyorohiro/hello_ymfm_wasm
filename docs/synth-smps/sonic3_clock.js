// SPDX-License-Identifier: BSD-3-Clause
import {sonic3DAC,sonic3FM,sonic3PSG} from './sonic3_fm.js';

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
    return sonic3PSG(song,t,config,v=>{if(!effects.has(t.label)) psg(v);});
  });
  let active,index;
  function trigger(effect) {
    if(active) throw Error('Wait for the current SFX to finish.');
    active=effect;
    index=0;
    for(const label of effect.ends.keys()) effects.set(label,effect);
  }
  function updateEffect() {
    for(const [port,reg,value] of active.frames[index]) {
      if(port===2) psg(value);
      else ym(reg,value,port);
    }
    for(const [label,end] of active.ends) if(end===index) {
      effects.delete(label);
      tracks.find(t=>t?.state.label===label)?.restore();
    }
    if(++index===active.frames.length) active=null;
  }
  function tick() {
    if(state.command===255) throw Error("Restore requires previous music state");
    state.frame++;
    if(active) {
      if(index===0) updateEffect(); // loader
      if(active) updateEffect(); // first or subsequent interrupt
    }
    const sum=state.accumulator+state.tempo;
    state.accumulator=sum&255;
    if(sum>255) for(const t of tracks) if(t) t.state.wait=(t.state.wait+1)&255;
    for(const t of tracks) {
      if(!t || t.state.stopped) continue;
      t.tick();
      if(t===tracks[0] && t.state.stopped) break;
    }
  }
  return {state,tracks,tick,effects,trigger};
}
