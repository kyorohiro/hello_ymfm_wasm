// SPDX-License-Identifier: BSD-3-Clause
import {binary} from './multipcm_wasm.js';

let module;
const block = 4096;
export function createMultipcmPlayback(clock) {
  if (!Number.isInteger(clock) || clock<=0) throw RangeError('Invalid MultiPCM clock');
  module ??= new WebAssembly.Module(Uint8Array.from(atob(binary), c=>c.charCodeAt(0)));
  const api=new WebAssembly.Instance(module).exports;
  api._initialize();
  const chip=api.__heap_base.value;
  const left=chip+api.multipcm_size(), right=left+block*4, base=right+block*4;
  let size=0, muted=0;
  function reset(){
    api.multipcm_init(chip,clock);
    api.multipcm_rom(chip,base,size);
  }
  reset();
  function loadSampleMemory(data,offset,total){
    if (!Number.isInteger(total)||total<0||total>0x1000000||!Number.isInteger(offset)||offset<0||offset+data.length>total)
      throw RangeError('Invalid MultiPCM ROM range (maximum 16 MiB)');
    const extra=base+total-api.memory.buffer.byteLength;
    if(extra>0)api.memory.grow(Math.ceil(extra/65536));
    const rom=new Uint8Array(api.memory.buffer,base,total);
    if(total!==size)rom.fill(0);
    rom.set(data,offset);
    size=total;
    api.multipcm_rom(chip,base,size);
  }
  function processFrames(n){
    const l=new Float32Array(n),r=new Float32Array(n);
    for(let i=0;i<n;i+=block){
      const frames=Math.min(n-i,block);
      api.multipcm_render(chip,left,right,frames,muted);
      l.set(new Float32Array(api.memory.buffer,left,frames),i);
      r.set(new Float32Array(api.memory.buffer,right,frames),i);
    }
    return {left:l,right:r};
  }
  function settings(ch){
    const [playing,id,start,length,loop,bits,step,pan,level,position,stage]=
      Array.from({length:11},(_,field)=>api.multipcm_get(chip,ch,field)>>>0);
    return {playing,id,start,length,loop,bits,pan,level,position,stage,rate:step/4194304*clock/224};
  }
  return {
    multipcmTarget:{
      writeRegister:(port,value)=>api.multipcm_write(chip,port,value),
      setBank:(mask,page)=>api.multipcm_bank(chip,mask,page),loadSampleMemory,
    },
    inspection:{settings,active:ch=>api.multipcm_get(chip,ch,0),
      decode:(ch,i)=>api.multipcm_decode(chip,ch,i),
      advance:n=>api.multipcm_render(chip,0,0,n,0),
    },
    sampleRate:()=>clock/224,processFrames,reset,
    clearSampleMemory(){size=0;api.multipcm_rom(chip,0,0);},
    dispose(){},
    setChannelMuted(ch,on){
      if(!Number.isInteger(ch)||ch<0||ch>=28)throw RangeError('Invalid MultiPCM channel');
      muted=on?muted|(1<<ch):muted&~(1<<ch);
    },
  };
}
