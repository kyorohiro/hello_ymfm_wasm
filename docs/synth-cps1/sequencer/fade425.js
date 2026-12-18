// SPDX-License-Identifier: BSD-3-Clause
import {firstCarrierAlgorithm, driverPatch425} from './fm-audition.js';
import {okiAttenuation425} from './oki-phrase.js';
import {okiStop425} from './oki-audition.js';

import {Fade425} from './audition-clock.js';

function attenuated(writes,algorithm,offset) {
  return writes.map(w=>{
    const op=(w.register-0x60)>>3;
    return op>=0 && op<4 && algorithm>=firstCarrierAlgorithm[op] ? {...w,value:Math.min(127,w.value+offset)} : w;
  });
}

export class MusicFade425 {
  state=new Fade425();
  #time=0;
  #patches=new Map();
  #notes=new Map();
  #volume=new Map();
  #master=null;

  apply(frame) {
    this.state.advance((frame.timeMs-this.#time)/16);
    this.#time=frame.timeMs;
    for(const row of frame.instructions) {
      const {slot,mnemonic,bytes}=row;
      if(mnemonic==='MASTER_VOL') this.#master=bytes[1];
      if(slot.startsWith('OKI')){
        if(mnemonic==='VOL') this.#volume.set(slot,bytes[1]);
        if(mnemonic==='NOTE' && this.state.oki)
          row.okiAttenuation=okiAttenuation425(this.#volume.get(slot),this.#master,this.state.oki);
        continue;
      }
      if(mnemonic==='REST' || mnemonic==='END') this.#notes.delete(slot);
      if(mnemonic==='END') this.#patches.delete(slot);
      if(mnemonic==='INSTR'){
        this.#patches.set(slot,row.fmPatch);
        this.#notes.delete(slot);
      }
      const patch=this.#patches.get(slot);
      if(!patch) continue;
      if(mnemonic==='PAN' && row.fmPreview?.writes)
        this.#patches.set(slot,{...patch,writes:patch.writes.map(write=>
          write.register===row.fmPreview.writes[0].register ? row.fmPreview.writes[0] : write)});
      if(mnemonic==='NOTE' && row.fmPreview?.writes){
        const writes=row.fmPreview.writes;
        this.#notes.set(slot,writes);
        if(this.state.fm) row.fmPreview.writes=attenuated(writes,patch.algorithm,this.state.fm);
      }
    }
  }

  send(command,speed,slots) {
    const writes=[], commands=[];
    if(this.state.send(command,speed)){
      for(let ch=0;ch<8;ch++){
        const slot='FM'+(ch+1), patch=this.#patches.get(slot);
        for(const [base,value] of [[0x60,127],[0x80,0],[0xa0,0],[0xc0,0],[0xe0,255]])
          for(let i=0;i<4;i++) writes.push({register:base+ch+i*8,value});
        writes.push({register:8,value:120+ch},{register:8,value:ch});
        if(!patch) continue;
        writes.push(...driverPatch425(ch,patch));
        const note=this.#notes.get(slot);
        if(note) writes.push(...attenuated(note,patch.algorithm,this.state.fm));
      }
      const stop=okiStop425(0xf7,slots.mask);
      if(stop) commands.push(stop);
      slots.busy&=slots.mask;
      if(slots.savedBusy!==null) slots.savedBusy&=slots.mask;
      slots.retry=null;
    }
    return {writes,commands};
  }
}
