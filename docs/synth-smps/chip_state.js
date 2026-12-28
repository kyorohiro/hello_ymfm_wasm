// SPDX-License-Identifier: BSD-3-Clause
import {createYm2612RegisterState} from '../synth/synth_song_state.js';
import {createPsgRegisterState} from '../synth/synth_song_psg_state.js';

// Retain only the last 512 writes to $2A. The x axis is write order, not time.
export function chipState() {
  const fm=createYm2612RegisterState(),psg=createPsgRegisterState();
  const ring=new Uint8Array(512);
  let count=0,history;
  return {
    write(port,reg,value) {
      if(port===2) psg.write(value&255);
      else if(!port && reg===0x2a) {
        ring[count++%ring.length]=value;
        history=null;
      } else fm.write(port,reg,value&255);
    },
    snapshot() {
      if(!history) {
        history=new Uint8Array(Math.min(count,ring.length));
        for(let i=0;i<history.length;i++) history[i]=ring[(count-history.length+i)%ring.length];
      }
      return {fm:fm.snapshot(),psg:psg.snapshot(),history};
    }
  };
}
