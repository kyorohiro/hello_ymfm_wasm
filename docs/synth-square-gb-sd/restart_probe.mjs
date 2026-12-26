// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';

// Observe existing GBS checkpoints. Never write a counter into guest RAM.
export function checkRestart(start,legend){
  const base=legend?0xcb00:0xc100;
  const counters=({ram})=>[15,25,39,49,63,73].map(offset=>ram[base+offset]);
  const defaults=[0,legend?10:0,0,legend?10:0,0,legend?10:0];
  let count=0;
  for(let seed=0;seed<256;seed++){
    const values=defaults.map((_,i)=>(seed+37*i)&255);
    const mask=seed&7;
    const part=i=>[0xe3,values[i*2],0xea,values[i*2+1],mask&(1<<i)?0x8f:0x9f,0xff];
    const addresses=[0x5002,0x5300,0x5400];
    const reads=[],ends=[];
    const run=initAsPlay=>start([0xe7,128,...part(0)],[],[],{
      pulse:part(1),wave:part(2),initAsPlay,
      onRomRead(addr){
        if(addresses.includes(addr))reads.push(addr);
        if(addresses.includes(addr-5))ends.push(addr-5);
      }
    });
    const next=run(false),init=run(true),resume=run(false);
    next();
    assert.deepEqual(counters(next.save()),defaults);
    const end=mask?13:9;
    for(let call=1;call<=50;call++){
      ends.length=0;
      next();
      assert.deepEqual(ends,addresses.filter((_,i)=>call===(mask&(1<<i)?13:9)));
      const state=next.save();
      assert.deepEqual(counters(state),legend&&call>end?defaults:values,'PLAY '+call);
      if(![1,9,end+1,50].includes(call))continue;
      for(const song of [0,1]){
        // Re-enter INIT with A set to the zero-based subtune. Preserve the
        // previous CPU, RAM and bank. All song entries target our own tracks.
        state.cpu.registers[7]=song;
        init.restore(state);
        init();
        const restarted=init.save();
        assert.deepEqual(counters(restarted),defaults);
        resume.restore(restarted);
        reads.length=0;
        resume();
        assert.deepEqual(reads,addresses);
        assert.deepEqual(counters(resume.save()),values);
        count++;
      }
    }
  }
  return count;
}
