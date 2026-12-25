// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {traceFlow} from './flow.js';

// All three tracks run together, with different counters and independent branch targets.
function compare(start,legend,make){
  const tracks=[0x5002,0x5300,0x5400].map((base,i)=>{
    const ptr=offset=>[(base+offset)&255,(base+offset)>>8];
    const bytes=Uint8Array.from(make(ptr,i));
    const {rows,reason}=traceFlow(bytes,base);
    assert.equal(reason,'END');
    return {bytes,rows};
  });
  const reads=[];
  const next=start([0xe7,128,...tracks[0].bytes],[],[],{
    pulse:tracks[1].bytes,wave:tracks[2].bytes,
    onRomRead(addr){
      if((addr>=0x5002&&addr<0x5100)||(addr>=0x5300&&addr<0x5500))reads.push(addr);
    }
  });
  next();
  const calls=[],writes=[];
  for(const [index,{rows}] of tracks.entries())for(const {call,pc,size,op} of rows){
    if(op<0xd0||op===0xff){
      const reg=op===0xff?[8,8,13][index]:[8,3,12][index];
      const values=writes[call]??=[];
      if(reg===12)values.push([12,0]);
      else values.push([reg,255],[reg+1,7]);
    }
    const row=calls[call]??=[];
    for(let j=0;j<size;j++)row.push(pc+j);
  }
  for(let call=1;call<=calls.length;call++){
    reads.length=0;
    const events=next();
    if(call<calls.length){
      const apu=events.filter(e=>e.register!==undefined).map(e=>[e.register,e.value]);
      // FFL II resets the APU before the first command (experiment E).
      assert.deepEqual(apu.slice(call===1&&legend?10:0),writes[call]??[],'APU PLAY '+call);
    }
    assert.deepEqual(reads,calls[call]??[],'Track reads on PLAY '+call+' input '+tracks[0].bytes);
  }
}

export function checkFlow(start,legend){
  let cases=0;
  const check=make=>{compare(start,legend,make);cases++;};
  check(ptr=>[0xe1,...ptr(4),0x8f,0xbf,0xff]);
  check(ptr=>[0xeb,0,...ptr(5),0x8f,0xbf,0xff]);
  check(ptr=>[0xe3,3,0xe3,2,0xbf,0xe2,...ptr(4),0xeb,0,...ptr(13),0x8f,0xbf,0xff]);
  check(ptr=>[0xe1,...ptr(4),0xff,0xe1,...ptr(3)]);
  check(ptr=>[0xe3,3,0xbf,0xeb,1,...ptr(10),0xe2,...ptr(2),0xff]);
  check(ptr=>[0xe3,5,0xcf,0xe2,...ptr(2),0xff]);
  for(let n=0;n<256;n++){
    check((ptr,i)=>[0xe3,(n+i)&255,0xbf,0xe2,...ptr(2),0xeb,0,...ptr(10),0x8f,0xff]);
    for(const diff of [0,1,-1]){
      check((ptr,i)=>[0xe3,(n+i)&255,0xeb,(n+i+diff)&255,...ptr(7),0xbf,
        0xeb,(n+i)&255,...ptr(12),0x8f,0x9f,0xff]);
    }
  }
  return cases;
}
