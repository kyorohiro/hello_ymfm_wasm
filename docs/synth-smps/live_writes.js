// SPDX-License-Identifier: BSD-3-Clause
import {chipState} from './chip_state.js';
import {hex} from './driver.js';

// Each live engine has its own render cursor and bounded monitor.
export function liveWrites(changed) {
  const writes=[],keys=new Set(),levels=new Map();
  let chip=chipState();
  let frame=0,bytes=0,dirty=false,active=false;
  function clear() {
    chip=chipState();
    writes.length=0;
    keys.clear();
    levels.clear();
    frame=bytes=0;
    dirty=false;
    active=false;
    changed();
  }
  function record(port,reg,value) {
    chip.write(port,reg,value);
    if(port===0 && reg===0x2a) {
      bytes++;
      dirty=true;
      return;
    }
    if(port===0 && reg===0x28) {
      const slot=value&7;
      const channel=1+(slot&3)+(slot&4?3:0);
      if(value&0xf0) keys.add(channel);
      else keys.delete(channel);
    }
    if(port===2 && (value&0x90)===0x90) levels.set(1+((value>>5)&3),value&15);
    if(writes.length===24) writes.shift();
    writes.push([frame,port,reg,value]);
    changed();
  }
  return {
    clear,
    start(){clear(); active=true;},
    fm(reg,value,port=0){record(port,reg,value);},
    psg(value){record(2,0,value);},
    advance(){frame++; if(dirty) {dirty=false; changed();}},
    get active(){return active;},
    get chip(){return chip.snapshot();},
    get writes(){return writes;},
    get summary(){
      const parts=[...keys].sort().map(ch=>'FM'+ch+' On');
      for(const [ch,level] of levels) parts.push('PSG'+ch+' Att. '+level);
      if(bytes) parts.push('DAC bytes '+bytes);
      return parts.join(' · ') || 'No keys held';
    }
  };
}

export function formatWrites(writes) {
  return writes.map(([frame,port,reg,value])=>
    String(frame).padStart(6)+'  '+(port===2?'PSG       ':'YM'+port+'  $'+hex(reg)+'  ')+'$'+hex(value)).join('\n');
}
