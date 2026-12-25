// SPDX-License-Identifier: BSD-3-Clause
import {lengthUnits,pulseFragment} from './timing.js';

// One synthetic track at fixed E7=$80. Only execute addresses within the fragment.
export function traceFlow(bytes,base){
  if(!(bytes instanceof Uint8Array)||!Number.isInteger(base)||base<0||base+bytes.length>65536)
    throw RangeError('Expected a fragment within the 16-bit address space');
  let pc=base,counter=0,units=0;
  const rows=[],seen=new Set();
  function read(){
    if(pc<base||pc>=base+bytes.length)throw Error('Read outside fragment at $'+pc.toString(16));
    return bytes[pc++-base];
  }
  const address=()=>read()|(read()<<8);
  for(let i=0;i<4096;i++){
    const state=pc*512+counter*2+(units%2);
    if(seen.has(state))return {rows,reason:'Repeated state'};
    seen.add(state);
    const at=pc,before=counter,op=read(),call=1+2*Math.floor(units/2);
    let target=null;
    if(op===0xe3)counter=read();
    else if(op===0xe1)target=address();
    else if(op===0xe2){
      const dest=address();
      counter=(counter-1)&255;
      if(counter!==0)target=dest;
    }else if(op===0xeb){
      const value=read(),dest=address();
      if(counter===value)target=dest;
    }else if(op<0xd0&&[0,14,15].includes(op&15))units+=lengthUnits(op>>4);
    else if(op!==0xff)throw Error('Unsupported opcode at $'+at.toString(16));
    rows.push({call,pc:at,op,before,counter,size:pc-at,next:op===0xff?null:target??pc});
    if(op===0xff)return {rows,reason:'END'};
    if(target!==null)pc=target;
  }
  return {rows,reason:'Step limit'};
}

// Index by host PLAY call. The host sets duty and mixer before call 1.
export function compilePulseFlow({rows,reason},settings){
  if(reason!=='END')throw Error(reason+' · playback requires a finite sequence');
  const end=rows.at(-1).call;
  if(end>601)throw Error('Playback limit is 600 PLAY intervals');
  const notes=rows.filter(r=>r.op<0xd0).map(r=>r.op);
  if(!notes.length||(notes[0]&15)!==0)throw Error('Start playback with a pulse note (low digit 0)');
  const calls=Array.from({length:end+1},()=>[]);
  for(const event of pulseFragment(128,notes,settings)){
    calls[event.start].push(...event.writes);
    for(const update of event.updates)calls[update.call].push(...update.writes);
  }
  calls[end].push([8,255],[9,7]);
  return calls;
}
