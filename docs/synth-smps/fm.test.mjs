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
test('hold changes pitch without retrigger and rest releases',()=>{
  const {clock,writes,f}=setup([0xef,0,0xa5,1,0xe7,0xa6,1,0x80,1,0xf2]);
  advance(clock);
  writes.length=0;
  advance(clock); advance(clock);
  assert.equal(f.pitch,pitchWord(38));
  assert.deepEqual(writes.map(w=>w[0]),[0xa4,0xa0]);
  advance(clock); advance(clock);
  assert.equal(f.key,false);
});
test('missing voice fails without reading beyond the local bank',()=>{
  const {clock}=setup([0xef,1,0xf2]);
  assert.throws(()=>advance(clock),/Missing local FM voice/);
});
