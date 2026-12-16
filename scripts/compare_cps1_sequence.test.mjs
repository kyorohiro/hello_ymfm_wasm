// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {compareWrites,scoreWrites} from './compare_cps1_sequence.mjs';
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';

test('comparison aligns the first write and distinguishes timing from register order',()=>{
  const {writes}=scoreWrites('TRACK FM1\nINSTR 0\nNOTE 7, 1\nEND',{ticks:1});
  const actual=writes.slice(25);
  const ref=actual.map((w,i)=>({...w,sample:200+i*3}));
  const result=compareWrites(ref,actual);
  assert.equal(result.firstWriteMismatch,null);
  assert.equal(result.firstTimingMismatch.index,1);
  assert.equal(result.firstTimingMismatch.delta,-3);
  assert.equal(result.maxPrefixDeltaSamples,6);
  assert.equal(compareWrites(ref,actual,6).firstTimingMismatch,null);
  assert.equal(compareWrites(actual,actual.toReversed()).firstWriteMismatch.index,0);
  assert.equal(compareWrites(ref,actual.slice(0,2)).firstWriteMismatch.index,2);
  assert.throws(()=>compareWrites([],actual),/Empty/);
  assert.throws(()=>compareWrites(ref.toReversed(),actual),/ordered/);
});

test('binary and text score deadlines agree across gates and simultaneous OKI starts',()=>{
  const source='TRACK FM1\nINSTR 0\nNOTE 7, 1\nEND\nTRACK OKI1\nINSTR 1\nNOTE 12, 1\nEND';
  const image=assembleSong(source,{version:'4.25',base:0x4000});
  const a=scoreWrites(source,{ticks:4});
  assert.deepEqual(scoreWrites(image,{ticks:4}),a);
  assert.deepEqual(a.writes.slice(28).map(w=>[w.sample,w.chip,w.value]),
    [[0,'MSM6295',139],[0,'MSM6295',17],[11290,'YM2151',0]]);
  assert.throws(()=>scoreWrites(source,{ticks:0}),/ticks/);
});
