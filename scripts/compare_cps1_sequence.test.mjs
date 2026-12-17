// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {compareRam,compareWrites,scoreWrites} from './compare_cps1_sequence.mjs';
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

const sourceRam='TRACK FM1\nTEMPO 128\nGATE 128\nNOTE 13, 1\nEND';
const ramMap={slot:'FM1',wait:[0xd000],gate:[0xd001],tempo:[0xd003,0xd002],boundary:0xd004};
const vector={port:'vectorRead'};
const store=(offset,value)=>({port:'workRam',access:'W',address:0xd000+offset,value});
const ramBus=[vector,store(0,3),store(1,1),store(2,0),store(3,128),store(4,0),
  vector,vector,store(0,2),store(1,0),store(4,0)].map((e,id)=>({...e,id}));

test('RAM comparison retains untouched tempo bytes and checks optional IRQ spacing',()=>{
  const config={ticks:2,ramMap:{...ramMap,compareVectors:true}};
  assert.equal(compareRam(ramBus,sourceRam,config).matchedTicks,2);
  const early=ramBus.filter(e=>e.id!==7);
  const mismatch=compareRam(early,sourceRam,config).firstMismatch;
  assert.equal(mismatch.busEvent,10);
  assert.equal(mismatch.expected.vectorOffset,2);
  assert.equal(mismatch.observed.vectorOffset,1);
  assert.equal(compareRam(early,sourceRam,{ramMap,ticks:2}).matchedTicks,2);
});

test('missing observations cannot match zero and a short capture fails at its first missing tick',()=>{
  const check=bus=>compareRam(bus,sourceRam,{ramMap,ticks:2}).firstMismatch;
  assert.equal(check(ramBus.filter(e=>e.id!==3)).observed.tempo,null);
  assert.equal(check(ramBus.slice(0,-1)).tick,1);
  assert.equal(check(ramBus.slice(0,-1)).observed,null);
  assert.equal(check(ramBus.map(e=>e.id===9?store(1,1):e)).observed.gate,1);
  assert.throws(()=>compareRam(ramBus,sourceRam,{ramMap:{...ramMap,gate:ramMap.wait},ticks:2}),/Overlapping/);
});
