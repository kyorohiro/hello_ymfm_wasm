// SPDX-License-Identifier: BSD-3-Clause
import {updateMs5} from './timer5.js';
// $D034 is an unsigned accumulator. The sign byte at $D036 stays
// negative at the fade-out floor, even after the first borrow.
export class MusicFade5 {
  state={command:null,speed:0,active:false,phase:0,gain:256};
  #time=0;

  send(command,speed) {
    if(![0xf8,0xf9].includes(command)||!Number.isInteger(speed)||speed<0||speed>255)
      throw RangeError('Expected $F8 or $F9 and speed 0–255');
    const s=this.state;
    if(!s.active)s.phase=command===0xf8 ? 0 : 65535;
    Object.assign(s,{command,speed,active:true,gain:s.phase>>8});
    return {writes:[],commands:[]};
  }

  advance(steps) {
    const s=this.state;
    if(!s.active||!steps)return;
    if(s.command===0xf9)s.phase=s.speed ? Math.max(0,s.phase-s.speed*steps) : 0;
    else {
      s.phase+=s.speed*steps;
      if(s.phase>65535){
        s.phase=0;
        s.active=false;
      }
    }
    s.gain=s.active ? s.phase>>8 : 256;
  }

  apply(frame) {
    const steps=Math.floor(frame.timeMs*2/updateMs5+1e-9);
    this.advance(steps-this.#time);
    this.#time=steps;
    if(!this.state.active)return;
    const gain=this.state.gain;
    for(const row of frame.instructions){
      if(row.mnemonic!=='NOTE')continue;
      if(row.fmPreview?.fadeMask){
        for(const w of row.fmPreview.writes){
          if(w.register>=96 && w.register<128 && (row.fmPreview.fadeMask & (1<<((w.register-96)>>3))))
            w.value=127-(((127-w.value)*gain)>>8);
        }
      }
      if(row.okiLevel!==undefined){
        const scaled=(row.okiLevel*gain)>>8;
        if(!scaled)row.fadeSkipped=true;
        else{
          row.okiTrigger=(16<<(Number(row.slot.slice(3))-1))|((8-scaled)&255);
          row.okiAttenuation=row.okiTrigger&15;
        }
      }
    }
  }
}
