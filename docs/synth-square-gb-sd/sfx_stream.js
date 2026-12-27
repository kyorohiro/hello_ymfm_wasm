// SPDX-License-Identifier: BSD-3-Clause
import {streamApu} from './driver/apu.js';
import {createSfx} from './sfx.js';

// Run the score and the effect on one PLAY clock. This layer sees only
// sequencer events and register writes, never the reference CPU or its RAM.
export function streamWithSfx(bytes,track,profile,programs){
  const first=profile==='ffl1';
  const music={nr11:0,nr12:first?0:16,nr13:0,nr14:0,pulseRoute:0,noiseRoute:0};
  let nr51=0,words,claimed=0,pending=0;
  const fx=createSfx(profile,(r,v)=>{
    if(r===21)nr51=v;
    words.push(r<<8|v);
  });
  const bus={
    occupied:ch=>!!(claimed&(1<<(ch-1))),
    pan(ch,value){
      const mask=17<<(ch-1);
      if(ch===1)music.pulseRoute=value&mask;
      if(ch===4)music.noiseRoute=value&mask;
      if(bus.occupied(ch))return null;
      return (nr51&~mask)|(value&mask);
    },
    rest(){
      if(!bus.occupied(1)){music.nr13=255;music.nr14=7;}
    },
    write(r,v,rest){
      if(r===21)nr51=v;
      if(first){
        if(r===2&&!rest)music.nr12=v;
        if(!bus.occupied(1)){
          if(r===3)music.nr13=v;
          if(r===4&&v<128)music.nr14=v;
        }
        if(rest)return true;
      }else if(r===1)music.nr11=v;
      if(r<=4)return !bus.occupied(1);
      if(r>=16&&r<=19)return !bus.occupied(4);
      return true;
    }
  };
  const next=streamApu(bytes,track,profile,programs,bus);
  // Keep past PLAY snapshots unchanged while the audio queue renders ahead.
  let initialized=false,monitor;
  function record(ch,{source,address,duration}){
    monitor={...monitor,[ch]:{source,address,duration,start:call}};
  }
  let call;
  function step(){
    if(!first)claimed|=pending;
    const batch=next();
    initialized=true;
    if(first)claimed|=pending;
    call=batch.call;
    if(pending)monitor={...monitor,trigger:call};
    pending=0;
    if(claimed){
      words=batch.words;
      for(const ch of fx.tick(nr51,music,record)){
        claimed&=~(1<<(ch-1));
        if(monitor[ch]&&monitor[ch].end==null)
          monitor={...monitor,[ch]:{...monitor[ch],end:call}};
      }
      if(claimed)batch.done=false;
    }
    if(monitor)batch.sfx=monitor;
    return batch;
  }
  step.start=input=>{
    if(!initialized)throw Error('Start SFX after INIT');
    if(pending)throw Error('SFX request already pending for next PLAY');
    if(!input?.pulse&&!input?.noise)throw Error('Expected a pulse or noise stream');
    fx.start(input);
    pending=(input.pulse?1:0)|(input.noise?8:0);
  };
  return step;
}
