// SPDX-License-Identifier: BSD-3-Clause
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';

// Mirrors GameboyApu::tickLength and the NRx4 enable/trigger sequence.
// The core continues advancing an enabled counter after it has wrapped.
export function createDmgLengthCounter(mask){
  let value=0,counting=false,enabled=false,expired=false;
  function tick(ticks=1){
    if(!enabled || ticks===0)return false;
    const wrapped=value+ticks>mask;
    value=(value+ticks)&mask;
    if(wrapped){counting=false;expired=true;}
    return wrapped;
  }
  return {
    tick,
    load(byte){value=byte&mask;counting=true;expired=false;},
    control(byte,extraClock){
      const wasEnabled=enabled;
      enabled=Boolean(byte&64);
      const cut=enabled && !wasEnabled && extraClock && counting && tick();
      if(byte&128){
        counting=true;expired=false;
        if(!value && extraClock)tick();
        return false; // A trigger reopens the gate after the enable-edge clock.
      }
      return cut;
    },
    powerOff(){enabled=counting=expired=false;},
    get remaining(){return enabled?(expired?0:mask+1-value):null;},
  };
}

export function createDmgLengthCursor(buffer,chipIndex=0){
  let counters,clock,powered,phase,frameCycles,step;
  return createStreamMonitorCursor(buffer,{
    targets:{},
    reset(header){
      clock=header.gameBoyDmgClock&0x3fffffff;
      counters=[63,63,255,63].map(createDmgLengthCounter);
      powered=false;phase=frameCycles=step=0;
    },
    onEvent(e){
      if(e.type!=='gameboy-dmg-write' || e.chipIndex!==chipIndex)return;
      const r=e.register;
      if(r===22){
        powered=Boolean(e.value&128);
        if(!powered)for(const c of counters)c.powerOff();
      }else if(r<20){
        const ch=Math.floor(r/5),offset=r%5;
        if(offset===1)counters[ch].load(e.value);
        if(powered && offset===4)counters[ch].control(e.value,!(step&1));
      }
    },
    advance(frames){
      const cycles=Math.ceil((frames*clock-phase)/44100);
      phase+=cycles*44100-frames*clock;
      if(!powered)return;
      frameCycles+=cycles;
      const steps=Math.floor(frameCycles/8192);
      frameCycles%=8192;
      const ticks=Math.floor(((step&1)+steps)/2);
      step=(step+steps)&7;
      if(ticks)for(const c of counters)c.tick(ticks);
    },
    snapshot:()=>counters.map(c=>c.remaining),
  });
}

export function mountDmgLengths(root,buffer,getChip){
  let cursor,index;
  return {root,render(position,loop){
    if(!cursor || index!==getChip()){
      index=getChip();cursor=createDmgLengthCursor(buffer,index);
    }
    const values=cursor.read(Math.max(0,Math.floor(position)),loop);
    for(let ch=0;ch<root.children.length;ch++){
      const output=root.children[ch].querySelector('[data-length-counter]');
      const ticks=values?.[ch];
      output.hidden=ticks==null;
      if(ticks!=null){
        const text=ticks===0?'Length expired':'Length · '+ticks+(ticks===1?' tick':' ticks');
        if(output.textContent!==text)output.textContent=text;
      }
    }
  }};
}
