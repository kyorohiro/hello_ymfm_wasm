// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {sequenceFrames} from './sequence_monitor.js';
import {traceFlow} from './flow.js';

test('keep track state across empty PLAYs, distinguish repeated writes from changes',()=>{
  const track={channel:2,...traceFlow(Uint8Array.of(0x90,0x9e,0x9f,255),0x5000)};
  const calls=Array.from({length:track.rows.at(-1).call+1},()=>[]);
  calls[0]=[[6,128],[21,255]];
  calls[1]=[[7,242],[8,3],[9,134]];
  calls[3]=[[7,242],[8,4],[9,134]];
  const frames=sequenceFrames([track],calls);
  const [note,hold,rest,end]=track.rows.map(r=>frames[r.call].states[1]);
  assert.deepEqual([hold,rest,end],['Hold '+note,'Rest','End']);
  assert.equal(frames[2].values[6],128);
  assert.equal(frames[2].values[8],3);
  assert.equal(frames[2].touched.size,0);
  assert.deepEqual([...frames[3].changed],[8]);
  assert.deepEqual([...frames[3].touched],[7,8,9]);
  assert(frames[3].triggers.has(9));
  assert(!frames[4].triggers.size);
});

test('Wave trigger survives later writes in the same PLAY and the Wave bytes persist',()=>{
  const calls=[[],[[32,17],[14,135],[14,7]],[],[[32,18],[32,17]]];
  const frames=sequenceFrames([],calls);
  assert(frames[1].triggers.has(14));
  assert.equal(frames[1].values[14],7);
  assert.equal(frames[2].values[32],17);
  assert(frames[3].changed.has(32));
  assert.equal(frames[3].values[32],17);
});
