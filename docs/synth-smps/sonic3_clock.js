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
  const tracks=Array.from({length:9},(_,i)=>{
    const t=slots.get(i);
    if(!t) return null;
    if(i===0) return sonic3DAC(song,t,config,ym,request);
    if(i<=5) return sonic3FM(song,t,config,ym);
    return sonic3PSG(song,t,config,psg);
  });
  function tick() {
    if(state.command===255) throw Error("Restore requires previous music state");
    state.frame++;
    const sum=state.accumulator+state.tempo;
    state.accumulator=sum&255;
    if(sum>255) for(const t of tracks) if(t) t.state.wait=(t.state.wait+1)&255;
    for(const t of tracks) {
      if(!t || t.state.stopped) continue;
      t.tick();
      if(t===tracks[0] && t.state.stopped) break;
    }
  }
  return {state,tracks,tick};
}
