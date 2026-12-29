// SPDX-License-Identifier: BSD-3-Clause
import {sonic3DACSample} from './sonic3_dac.js';
import {sonic3Clock} from './sonic3_clock.js';
import {dacClock} from './dac.js';

// Preview policy: start at the requesting frame, with uninterrupted Z80
// sample timing. No per-song IRQ costs are available from a folder.
const streams=new WeakMap();
export function stream(drum) {
  if(!streams.has(drum)) {
    const length=2*drum.bytes.length+2;
    const times=new Uint32Array(length),values=new Uint8Array(length);
    let index=0;
    sonic3DACSample(drum.bytes,drum.rate,(time,reg,value)=>{
      times[index]=time;
      values[index++]=value;
    });
    streams.set(drum,{times,values});
  }
  return streams.get(drum);
}

export function startSonic3(song,ym,psg) {
  const silent=!ym;
  ym??=()=>{};
  psg??=()=>{};
  for(const mute of [0x9f,0xbf,0xdf,0xff]) psg(mute);
  const dac={active:false};
  const driver=song.soloEffect?sonic3Clock({tracks:[],tempo:0,knuckles:song.folder?.knuckles},{},{ym,psg}):song.folder.clock(song.musicId,{ym,psg,request:(id,drum)=>{
    Object.assign(dac,stream(drum),{active:true,event:id|128,index:0,elapsed:0});
  }});
  if(song.soloEffect) driver.trigger(song.soloEffect);
  const tracks=driver.tracks.filter(Boolean).map(t=>t.state);
  const clock={song,tracks,effects:driver.effects,interrupt:driver.interrupt,trigger:driver.trigger,dac,ticks:0,...driver.state};
  function tick() {
    if(clock.ended) return;
    if(clock.accumulator+clock.tempo<256) clock.ticks++;
    driver.tick();
    Object.assign(clock,driver.state);
    const active=driver.active??driver;
    clock.tempo=active.state.tempo;
    clock.accumulator=active.state.accumulator;
    if(active===driver) clock.tracks=tracks;
    else if(clock.tracks===tracks) clock.tracks=active.tracks.filter(Boolean).map(t=>t.state);
    for(const t of clock.tracks) if(t.last!==t.observed) {
      t.lastFrame=clock.frame;
      t.observed=t.last;
    }
    clock.restore=clock.command===255;
    clock.ended=clock.restore || (!clock.oneUp && !driver.pending.length && !clock.effects.size && tracks.every(t=>t.stopped) && (silent || !dac.active));
  }
  const render=(chip,n,rate)=>renderDrum(dac,ym,chip,n,rate);
  return Object.assign(clock,{tick,render});
}

export function renderDrum(dac,ym,chip,n,rate) {
  if(!dac.out || dac.out.left.length<n)
    dac.out={left:new Float32Array(n),right:new Float32Array(n)};
  let offset=0;
  while(offset<n) {
    while(dac.active && dac.times[dac.index]*rate<=dac.elapsed) {
      const i=dac.index++;
      dac.active=dac.index<dac.values.length;
      ym(i===0 || !dac.active?0x2b:0x2a,dac.values[i],0);
    }
    const count=dac.active?Math.min(n-offset,Math.ceil((dac.times[dac.index]*rate-dac.elapsed)/dacClock)):n-offset;
    const view=chip.generateStereoView(count);
    for(const side of ['left','right']) dac.out[side].set(view[side].subarray(0,count),offset);
    offset+=count;
    dac.elapsed+=count*dacClock;
  }
  return dac.out;
}
