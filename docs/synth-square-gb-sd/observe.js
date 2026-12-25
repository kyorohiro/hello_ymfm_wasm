// SPDX-License-Identifier: BSD-3-Clause
import {createGbsDriver} from '../vgm_analyzer/gbs/driver.js';

export function observe(next,seconds){
  if(!Number.isInteger(seconds)||seconds<1||seconds>120)throw RangeError('Choose 1–120 seconds');
  const intervals=Array.from({length:4},()=>[]);
  function close(ch,end,reason){
    if(start[ch]==null)return;
    const part=intervals[ch].at(-1);
    part.end=end;
    part.reason=reason;
    start[ch]=null;
  }
  const channels=Array.from({length:4},()=>({triggers:0,after:0,duty:0,levelWrites:0,pitch:0,firstPitch:null}));
  const regs=new Uint8Array(48),start=Array(4).fill(null),recent=[];
  let frame=0,waveBytes=0,calls=0,writes=0;
  while(frame<seconds*44100){
    if(++calls>500000)throw Error('Driver call limit');
    for(const event of next()){
      if(event.type==='wait'){frame+=event.samples;if(frame>=seconds*44100)break;continue;}
      if(++writes>2000000)throw Error('Write limit');
      const {register:r,value:v}=event,old=regs[r];
      regs[r]=v;
      if(writes<=3)continue; // Synthetic power, volume and routing in createGbsDriver.
      recent[(writes-4)%64]={frame,address:0xff10+r,value:v};
      if(r>=32){waveBytes++;continue;}
      if(r===22&&!(v&128)){for(let i=0;i<4;i++)close(i,frame,'Power off');regs.fill(0,0,23);}
      if(r>=20)continue;
      const ch=Math.floor(r/5),slot=r%5,c=channels[ch];
      if((ch===1||ch===3)&&slot===0)continue;
      if(slot===4&&(v&128)){
        close(ch,frame,'Retrigger');
        c.triggers++;start[ch]=frame;
        const parts=intervals[ch];
        if(parts.length===128)parts.shift();
        parts.push({id:c.triggers,frame,after:0,changes:[]});
      }
      if(start[ch]!=null){
        const part=intervals[ch].at(-1);
        if(frame>start[ch])part.after++;
        if(slot===4||slot===3||slot===2||(slot===1&&ch<2)){
          const base=ch*5;
          const period=regs[base+3]|((regs[base+4]&7)<<8);
          const change={dt:frame-start[ch],period:ch===3?null:period,
            duty:ch<2?regs[base+1]>>6:null,level:ch===2?(regs[12]>>5)&3:regs[base+2]>>4};
          // Last value for the host call, without intermediate split-byte pitches.
          if(part.changes.at(-1)?.dt===change.dt)part.changes.pop();
          if(part.changes.length<128)part.changes.push(change);
          else part.truncated=true;
        }
      }
      if(start[ch]!=null&&frame>start[ch]){
        c.after++;
        if(ch<2&&slot===1&&((old^v)&192))c.duty++;
        if(slot===2)c.levelWrites++;
        if(ch<3&&((slot===3&&old!==v)||(slot===4&&((old^v)&7)))){
          c.pitch++;
          const delay=frame-start[ch];
          c.firstPitch=Math.min(c.firstPitch??Infinity,delay);
        }
      }
      if(ch===2?slot===0&&!(v&128):slot===2&&!(v&248))close(ch,frame,'DAC off');
    }
  }
  for(let i=0;i<4;i++)close(i,seconds*44100,'Window end');
  const head=recent.length===64?(writes-3)%64:0;
  return {seconds,channels,intervals,waveBytes,recent:[...recent.slice(head),...recent.slice(0,head)]};
}

export const analyze=({bytes,track},seconds)=>observe(createGbsDriver(bytes,track),seconds);
