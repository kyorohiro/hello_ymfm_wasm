// SPDX-License-Identifier: BSD-3-Clause
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';

// Mirrors GameboyApu::tickLength and the NRx4 enable/trigger sequence.
// The core continues advancing an enabled counter after it has wrapped.
class LengthCounter {
  constructor(mask){
    Object.assign(this,{mask,value:0,counting:false,enabled:false,expired:false});
  }
  tick(ticks=1){
    if(!this.enabled || ticks===0)return false;
    const wrapped=this.value+ticks>this.mask;
    this.value=(this.value+ticks)&this.mask;
    if(wrapped){this.counting=false;this.expired=true;}
    return wrapped;
  }
  load(byte){this.value=byte&this.mask;this.counting=true;this.expired=false;}
  control(byte,extraClock){
    const wasEnabled=this.enabled;
    this.enabled=Boolean(byte&64);
    const cut=this.enabled && !wasEnabled && extraClock && this.counting && this.tick();
    if(byte&128){
      this.counting=true;this.expired=false;
      if(!this.value && extraClock)this.tick();
      return false;
    }
    return cut;
  }
  powerOff(){this.enabled=this.counting=this.expired=false;}
  get remaining(){return this.enabled?(this.expired?0:this.mask+1-this.value):null;}
}

export function createDmgLengthCounter(mask){return new LengthCounter(mask);}

export class DmgLengths {
  constructor(clock){
    this.clock=clock&0x3fffffff;
    this.counters=[63,63,255,63].map(createDmgLengthCounter);
    this.powered=false;
    this.phase=this.frameCycles=this.step=0;
  }
  static restore(state){
    for(const counter of state.counters)Object.setPrototypeOf(counter,LengthCounter.prototype);
    return Object.setPrototypeOf(state,DmgLengths.prototype);
  }
  write(r,value){
    if(r===22){
      this.powered=Boolean(value&128);
      if(!this.powered)for(const counter of this.counters)counter.powerOff();
    }else if(r>=0 && r<20){
      const ch=Math.floor(r/5),offset=r%5;
      if(offset===1)this.counters[ch].load(value);
      if(this.powered && offset===4 && this.counters[ch].control(value,!(this.step&1)))return ch;
    }
    return -1;
  }
  advance(frames,onExpire,onSweep){
    const cycles=Math.ceil((frames*this.clock-this.phase)/44100);
    const previousPhase=this.phase;
    this.phase+=cycles*44100-frames*this.clock;
    if(!this.powered)return;
    const elapsed=this.frameCycles+cycles;
    const steps=Math.floor(elapsed/8192);
    const parity=this.step&1;
    const ticks=Math.floor((parity+steps)/2);
    const frameOffset=cyclesUntilStep=>Math.floor(((cyclesUntilStep-1)*44100+previousPhase)/this.clock)+1;
    if(onSweep){
      // On steps 2 and 6 the APU clocks sweep before length at the same instant.
      for(let step=2-parity;step<=steps;step+=2){
        const offset=frameOffset(step*8192-this.frameCycles);
        if(((this.step+step)&3)===2)onSweep(offset);
        for(const [ch,counter] of this.counters.entries()){
          if(counter.tick())onExpire(ch,offset);
        }
      }
    }else if(ticks)for(const [ch,counter] of this.counters.entries()){
      const remaining=counter.remaining;
      if(onExpire && remaining>0 && remaining<=ticks){
        const untilCut=(2*remaining-parity)*8192-this.frameCycles;
        // First 44.1 kHz frame whose accumulated chip cycles reach the cutoff.
        const offset=frameOffset(untilCut);
        onExpire(ch,offset);
      }
      counter.tick(ticks);
    }
    this.frameCycles=elapsed%8192;
    this.step=(this.step+steps)&7;
  }
}

export function createDmgLengthCursor(buffer,chipIndex=0){
  let lengths;
  return createStreamMonitorCursor(buffer,{
    targets:{},
    reset(header){lengths=new DmgLengths(header.gameBoyDmgClock);},
    onEvent(e){
      if(e.type==='gameboy-dmg-write' && e.chipIndex===chipIndex)lengths.write(e.register,e.value);
    },
    advance(frames){lengths.advance(frames);},
    snapshot:()=>lengths.counters.map(c=>c.remaining),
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
