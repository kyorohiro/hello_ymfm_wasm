// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {endingTrace,isolatedTrace} from './endings.mjs';
import {outputEngine,renderWindows} from './output.mjs';

const config={tempo:128,codes:[8,5,5],cycling:false,restFirst:false,legend:false};
test('CH1 REST targets itself, END targets CH2, CH3 END targets Wave',()=>{
  const end=endingTrace(config),rest=endingTrace({...config,restFirst:true});
  assert.deepEqual(end[13],[[8,255],[9,7]]);
  assert.deepEqual(rest[13],[[3,255],[4,7]]);
  assert.deepEqual(rest[21],end[13]);
  assert.deepEqual(end[25],[[8,255],[9,7],[13,255],[14,7]]);
  assert.deepEqual(endingTrace({...config,codes:[8,8,8]})[13],
    [[8,255],[9,7],[8,255],[9,7],[13,255],[14,7]]);
});
test('CH1 and CH2 table updates have different phases and follow track commands',()=>{
  const rows=endingTrace({...config,cycling:true,codes:[9,5,8]});
  assert.deepEqual(rows[1].slice(-4),[[3,7],[4,7],[2,242],[4,135]]);
  assert.deepEqual(rows[3],[[8,7],[9,7],[7,242],[9,135]]);
  assert.deepEqual(rows[4],[[3,9],[4,7],[2,146],[4,135]]);
  assert.deepEqual(rows[9],[[8,255],[9,7],...rows[3]]);
});
test('FFL II postlude waits for final track and clears Wave RAM',()=>{
  const rows=endingTrace({...config,legend:true,codes:[9,8,5]});
  assert.deepEqual(rows[25],[[13,255],[14,7]]);
  assert.deepEqual(rows[26].filter(([r])=>r>=32),Array.from({length:16},(_,i)=>[32+i,255]));
  assert.deepEqual(rows[26].at(-1),[21,238]);
  assert.deepEqual(endingTrace(config)[26],[]);
});
test('CH1 can sustain after END, CH2 can recover on the next pitch update',async()=>{
  const engine=await outputEngine(44100);
  try{
    for(const legend of [false,true]){
      const render=(ch,options={})=>renderWindows(engine,isolatedTrace({...config,legend,...options},ch));
      const first=render(1),second=render(2),cycling=render(2,{cycling:true});
      assert(first(15,20).ac>0.24&&second(15,20).ac<0.003);
      assert(render(1,{restFirst:true})(15,20).ac<0.003);
      assert(render(2,{restFirst:true})(15,20).ac>0.21);
      assert(cycling(14,15).ac<0.005&&cycling(15,20).ac>0.17);
      assert(legend?first(27,28).peak===0:first(27,28).ac>0.24);
    }
  }finally{engine.dispose();}
});
