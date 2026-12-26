// SPDX-License-Identifier: BSD-3-Clause
import {observe} from '../observe.js';

// Keep INIT and each PLAY, even when there are zero writes or zero elapsed
// samples. The first three setup writes are needed for audio, not statistics.
export function captureWindow(next,seconds){
  const frames=[],offsets=[],words=[];
  let sample=0;
  const report=observe(()=>{
    const events=next();
    if(events[0]?.type==='wait')sample+=events[0].samples;
    if(sample<seconds*44100){
      frames.push(sample);
      offsets.push(words.length);
      for(const event of events){
        if(event.type!=='wait')words.push(event.register<<8|event.value);
      }
    }
    return events;
  },seconds);
  frames.push(seconds*44100);
  offsets.push(words.length);
  return {...report,trace:{frames:Uint32Array.from(frames),offsets:Uint32Array.from(offsets),words:Uint16Array.from(words)}};
}

export async function renderWindow({frames,offsets,words},apu,buffer,current,progress){
  let deadline=performance.now()+12;
  for(let i=0;i<frames.length-1;i++){
    for(let j=offsets[i];j<offsets[i+1];j++)apu.writeGameboyApu(words[j]>>8,words[j]&255);
    const count=frames[i+1]-frames[i];
    if(count){
      const pcm=apu.processFrames(count);
      buffer.copyToChannel(pcm.left,0,frames[i]);
      buffer.copyToChannel(pcm.right,1,frames[i]);
    }
    if(performance.now()>deadline){
      await new Promise(resolve=>setTimeout(resolve,0));
      if(!current())return false;
      progress?.(frames[i+1]/frames.at(-1));
      deadline=performance.now()+12;
    }
  }
  return true;
}

// Advance through skipped calls without keeping a register snapshot per PLAY.
export function gbsCursor({offsets,words}){
  let index=-1,values=[],last=[],result;
  return target=>{
    if(target<index){index=-1;values=[];last=[];}
    if(target===index)return result;
    for(let i=index+1;i<=target;i++){
      result=registerSnapshot(values,words.subarray(offsets[i],offsets[i+1]),offsets[i],last);
    }
    index=target;
    return result;
  };
}

export function registerSnapshot(values,words,offset=3,last=[]){
  const touched=new Set(),changed=new Set(),triggers=new Set();
  for(const word of words){
    const r=word>>8,v=word&255;
    if(offset++>=3){
      touched.add(r);
      if(values[r]!==v)changed.add(r);
      if(r<20&&r%5===4&&(v&128)){
        triggers.add(r);
        // Preserve the configuration at trigger time even if another
        // write silences the same channel before PLAY returns.
        const ch=(r-4)/5;
        if(ch===2?values[12]&96:values[r-2]&248){
          const saved=Array.from({length:48},(_,i)=>values[i]??0);
          saved[r]=v;
          last[ch]=saved;
        }
      }
    }
    values[r]=v;
    if(r===22&&!(v&128))values.fill(0,0,22);
  }
  // Lookahead must not expose later triggers to the current tick.
  return {values:values.slice(),touched,changed,triggers,last:last.slice()};
}
