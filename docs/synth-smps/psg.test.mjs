// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSong} from './driver.js';
import {startClock,advance} from './clock.js';
import {readPSG} from './psg.js';
import {renderFrame} from './audio.js';

function fixture(events,env=0) {
  const song=parseSong(Uint8Array.of(0,0,0,1,1,128,12,0,0,3,0,env,...events));
  song.psg={periods:[0x123,0],envelopes:[null,[1,15,3]]};
  const writes=[];
  const clock=startClock(song,null,x=>writes.push(x));
  writes.length=0; // Test track events after driver startup.
  return {clock,writes};
}
test('tone period, signed detune, attenuation, rest and end',()=>{
  const {clock,writes}=fixture([0xe1,255,0xec,254,129,1,128,1,0xf2]);
  for(let i=0;i<5;i++) advance(clock);
  assert.deepEqual(writes,[0x82,0x12,0x91,0x9f,0x9f]);
});
test('PSG envelope advances on non-carry frames, clamps and holds',()=>{
  const {clock,writes}=fixture([0xf5,1,129,5,0xf2]);
  for(let i=0;i<6;i++) advance(clock);
  assert.deepEqual(writes,[0x83,0x12,0x94,0x9f,0x96]);
});
test('noise writes period zero to tone 3 and gate mutes noise',()=>{
  const {clock,writes}=fixture([0xf3,0xe7,0xe8,1,130,3,0xf2]);
  advance(clock); advance(clock);
  assert.deepEqual(writes,[0xe7,0xc0,0,0xf3,0xff]);
});
test('hold continues envelope across notes',()=>{
  const {clock,writes}=fixture([129,1,0xe7,129,2,0xf2],1);
  for(let i=0;i<3;i++) advance(clock);
  assert.equal(writes.at(-1),0x96);
});
test('PSG software modulation updates between ticks',()=>{
  const {clock,writes}=fixture([0xf0,1,1,255,4,129,4,0xf2]);
  advance(clock); advance(clock);
  assert.deepEqual(writes,[0x83,0x12,0x93,0x82,0x12]);
});
test('reject unknown banks and pitch indices',()=>{
  assert.throws(()=>readPSG(new Uint8Array(4872)),/revision/);
  assert.throws(()=>advance(fixture([131,2]).clock),/outside/);
});
test('ignore unused WASM buffer capacity on shorter frames',()=>{
  const {clock}=fixture([129,96,0xf2]);
  const chip={sampleRate:()=>53267,generateStereoView:()=>({left:new Float32Array(888),right:new Float32Array(888)})};
  let n=0;
  for(let i=0;i<60;i++) n+=renderFrame(clock,chip,chip).left.length;
  assert.equal(n,53267);
});
test('FM volume command affects PSG and duration after rest does not mute twice',()=>{
  const {clock,writes}=fixture([0xe6,2,129,1,128,1,2,0xf2]);
  for(let i=0;i<5;i++) advance(clock);
  assert.deepEqual(writes,[0x83,0x12,0x95,0x9f]);
});
