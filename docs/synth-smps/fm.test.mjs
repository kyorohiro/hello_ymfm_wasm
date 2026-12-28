// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {startClock,advance} from './clock.js';
import {parseSong} from './driver.js';
import {fmProbe} from './demo.js';
import {pitchWord,readVoice} from './fm.js';

function setup(events) {
  const writes=[];
  const clock=startClock(parseSong(fmProbe(events)),(...args)=>writes.push(args));
  writes.length=0; // Test track events after driver startup.
  return {clock,writes,f:clock.tracks[1].fm};
}
test('FM voice, pitch high before low, key codes on second port',()=>{
  const {clock,writes,f}=setup();
  f.channel=3;
  advance(clock);
  assert.deepEqual(writes[0],[0xb0,7,1]);
  assert.deepEqual(writes.slice(-4),[[0x28,4,0],[0xa4,pitchWord(37)>>8,1],
    [0xa0,pitchWord(37)&255,1],[0x28,0xf4,0]]);
  assert.equal(pitchWord(13)-pitchWord(1),2048);
  assert.throws(()=>pitchWord(96));
});
test('algorithm 4 attenuates output slots only',()=>{
  const {clock,writes}=setup([0xe6,5,0xef,0,0xa5,4,0xf2]);
  readVoice(clock.song,0)[0]=4;
  advance(clock);
  assert.deepEqual(writes.filter(([r])=>r>=64 && r<80).map(w=>w[1]),[24,47,61,69]);
});
test('modulation and gate advance between duration ticks',()=>{
  const {clock,f}=setup([0xef,0,0xe8,2,0xf0,1,1,2,4,0xa5,10,0xf2]);
  advance(clock);
  assert.equal(f.bend,0);
  advance(clock);
  assert.equal(clock.ticks,1);
  assert.equal(f.bend,2);
  advance(clock);
  assert.equal(f.key,false);
});
test('hold repeats key on without key off and rest releases',()=>{
  const {clock,writes,f}=setup([0xef,0,0xa5,1,0xe7,0xa6,1,0x80,1,0xf2]);
  advance(clock);
  writes.length=0;
  advance(clock); advance(clock);
  assert.equal(f.pitch,pitchWord(38));
  assert.deepEqual(writes.map(w=>w[0]),[0xa4,0xa0,0x28]);
  advance(clock); advance(clock);
  assert.equal(f.key,false);
});
test('missing voice fails without reading beyond the local bank',()=>{
  const {clock}=setup([0xef,1,0xf2]);
  assert.throws(()=>advance(clock),/Missing local FM voice/);
});
test('held note writes base pitch before modulation and does not key off',()=>{
  const {clock,writes,f}=setup([0xef,0,0xf0,0,1,2,10,0xa5,1,0xe7,0xa5,2,0xf2]);
  advance(clock); advance(clock);
  assert.equal(f.bend,4);
  writes.length=0;
  advance(clock);
  assert.deepEqual(writes.map(w=>w[0]),[0xa4,0xa0,0x28,0xa4,0xa0]);
  assert.equal(writes[1][1],pitchWord(37)&255);
  assert.equal(writes[4][1],(pitchWord(37)+6)&255);
});
test('fill timeout reloads on rest and sends a later key off',()=>{
  const {clock,writes}=setup([0xe8,1,0xa5,1,128,3,0xf2]);
  advance(clock); advance(clock); advance(clock);
  writes.length=0;
  advance(clock);
  assert.deepEqual(writes,[[40,0,0]]);
});
test('volume before VOICE reads the zero pointer, negative volume skips refresh',()=>{
  const {clock,writes}=setup([0xe6,1,0xef,0,0xe6,254,0xa5,1,0xf2]);
  clock.song.initialTL=[7,8,9,10];
  advance(clock);
  assert.deepEqual(writes.filter(w=>w[0]>=64 && w[0]<80).map(w=>w[1]),[7,8,9,10,25,48,57,65]);
});
