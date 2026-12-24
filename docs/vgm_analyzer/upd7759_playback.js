// SPDX-License-Identifier: BSD-3-Clause
import {binary} from './upd7759_wasm.js';

let module;
const block = 4096;
export function createUpd7759Playback(clock) {
  if (!Number.isInteger(clock) || (clock&0x7fffffff)<4||(clock&0x7fffffff)>32000000) throw RangeError('Invalid µPD7759 clock');
  module ??= new WebAssembly.Module(Uint8Array.from(atob(binary), c=>c.charCodeAt(0)));
  const api=new WebAssembly.Instance(module).exports;
  api._initialize();
  const chip=api.__heap_base.value;
  const left=chip+api.upd7759_size(), right=left+block*4, base=right+block*4;
  let size=0, muted=0;
  function reset(){
    api.upd7759_init(chip,clock);
    if(size)api.upd7759_rom(chip,base,size);
  }
  reset();
  function loadSampleMemory(data,offset,total){
    if ((clock>>>31)||!Number.isInteger(total)||total<0||total>0x2000000||!Number.isInteger(offset)||offset<0||offset+data.length>total)
      throw RangeError('Invalid µPD7759 ROM range (maximum 32 MiB)');
    const extra=base+total-api.memory.buffer.byteLength;
    if(extra>0)api.memory.grow(Math.ceil(extra/65536));
    const rom=new Uint8Array(api.memory.buffer,base,total);
    if(total!==size)rom.fill(255);
    rom.set(data,offset);
    size=total;
    if(size)api.upd7759_rom(chip,base,size);
  }
  function processFrames(n){
    const l=new Float32Array(n),r=new Float32Array(n);
    for(let i=0;i<n;i+=block){
      const frames=Math.min(n-i,block);
      api.upd7759_render(chip,left,right,frames,muted);
      l.set(new Float32Array(api.memory.buffer,left,frames),i);
      r.set(new Float32Array(api.memory.buffer,right,frames),i);
    }
    return {left:l,right:r};
  }
  const get=field=>api.upd7759_get(chip,field);
  const rate=api.upd7759_rate(chip);
  function settings(){
    return {playing:!!get(0),stream:!!(clock>>>31),id:get(1),bank:get(2),address:get(3),
      header:get(4),hz:get(5)?rate/get(5):0,nibbles:get(6),buffered:get(7),level:get(8),starts:get(9)};
  }
  return {
    upd7759Target:{writeRegister:(port,value)=>api.upd7759_write(chip,port,value),loadSampleMemory},
    inspection:{settings,active:()=>!!get(0),advance:n=>api.upd7759_render(chip,0,0,n,0)},
    sampleRate:()=>rate,processFrames,reset,
    clearSampleMemory(){size=0;api.upd7759_rom(chip,0,0);},
    dispose(){},
    setChannelMuted(ch,on){
      if(ch!==0)throw RangeError('Invalid µPD7759 channel');
      muted=Number(on);
    },
  };
}
