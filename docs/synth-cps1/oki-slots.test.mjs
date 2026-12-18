// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {OkiSlots425} from './sequencer/oki-audition.js';

test('occupied slots suppress only their own music, stale reports cannot free a replacement',()=>{
  const s=new OkiSlots425();
  assert.deepEqual(s.music(3,1,0),[129,64]);
  const old=s.sent();
  assert.deepEqual(s.effect(3,5),[32,133,64,133,64]);
  const fresh=s.sent();
  s.poll(old,0);
  assert.deepEqual(s.music(3,1,0),[]);
  assert.deepEqual(s.music(2,2,1),[130,33]);
  assert.deepEqual(s.poll(fresh,2),[]);
  assert.equal(s.mask,0);
  assert.deepEqual(s.music(3,1,0),[129,64]);
  s.reset();
  s.poll(fresh,15);
  assert.equal(s.busy,0);
});

test('saved loop arbitration while a higher one-shot plays',()=>{
  for (const [priority,expected] of [[2,5],[3,7],[4,7]]) {
    const s=new OkiSlots425();
    s.effect(1,5,{priority:3,loop:true});
    s.effect(1,6,{priority:5});
    assert.deepEqual(s.effect(1,7,{priority,loop:true}),[]);
    assert.deepEqual(s.poll(s.sent(),0),[{voice:1,commands:[128+expected,16,128+expected,16]}]);
    assert.deepEqual(s.stop(),[8]);
  }
});

test('individual stops retain only V3/V4 priority, effect stop leaves music alone',()=>{
  const s=new OkiSlots425();
  for(let v=1;v<=4;v++) {
    s.effect(v,5,{priority:3,loop:true});
    s.stop(v);
    assert.equal(s.effect(v,6).length,v<=2?4:0);
  }
  s.music(3,5,0);
  assert.deepEqual(s.stop(),[24]);
  assert.equal(s.busy,4);
  assert.deepEqual(s.effect(3,6,{priority:0,loop:true}),[32,134,64,134,64]);
  assert.deepEqual(s.poll(s.sent(),0),[]);
  assert.equal(s.mask,0);
});
