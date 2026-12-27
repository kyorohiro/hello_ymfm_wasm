// SPDX-License-Identifier: BSD-3-Clause
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startClock,advance} from './clock.js';
import {parseSong} from './driver.js';
import {probe} from './demo.js';

function init(...bytes) {
  return startClock(parseSong(Uint8Array.of(0,0,1,0,1,128,10,0,0,0,...bytes)));
}
test('synchronized start, call and loop on second track, independent ends',()=>{
  const clock=startClock(parseSong(probe));
  advance(clock);
  assert.deepEqual(clock.tracks.map(t=>t.last.name),['END','NOTE','REST']);
  assert.equal(clock.accumulator,0);
  while(clock.frame<17) advance(clock);
  assert.deepEqual(clock.tracks.map(t=>t.stopped),[true,false,true]);
  assert.equal(clock.tracks[1].loops.get(0),1);
  while(clock.frame<33) advance(clock);
  assert.equal(clock.ended,true);
  assert.equal(clock.ticks,17);
});
test('tempo changes keep remainder, low initial tempo delays first event',()=>{
  const c=init(0xea,192,0x81,1,0xf2);
  c.tempo=c.accumulator=100;
  advance(c);
  assert.equal(c.tracks[0].last,null);
  advance(c);
  assert.equal(c.accumulator,44);
  assert.equal(c.tempo,192);
  advance(c);
  assert.equal(c.ticks,1);
  advance(c);
  assert.ok(c.ended);
});
test('duration-only reuses event, implicit duration reuses scaled value',()=>{
  const c=init(0xe5,3,0x82,1,0xe5,1,0x83,0xe7,2,0xf2);
  const t=c.tracks[0];
  for(let i=0;i<7;i++) advance(c);
  assert.equal(t.event,0x83);
  assert.equal(t.wait,3);
  for(let i=0;i<6;i++) advance(c);
  assert.equal(t.event,0x83);
  assert.equal(t.wait,2);
});
test('global divider affects subsequent tracks in same frame',()=>{
  const c=startClock(parseSong(Uint8Array.of(0,0,2,0,1,128,14,0,0,0,17,0,0,0,0xeb,4,0xf2,0x80,2,0xf2)));
  advance(c);
  assert.equal(c.tracks[1].wait,8);
});
test('duration wraps and waits 256 ticks',()=>{
  const c=init(0xe5,4,0x80,64,0xf2);
  for(let i=0;i<512;i++) advance(c);
  assert.equal(c.ended,false);
  advance(c);
  assert.equal(c.ended,true);
});
test('restore and runaway control flow do not hang',()=>{
  const c=init(0xe4);
  advance(c);
  assert.ok(c.restore && c.ended);
  assert.throws(()=>advance(init(0xf6,10,0)),/limit/);
});
