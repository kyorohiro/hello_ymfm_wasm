// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSong, cursor, decode, step} from './driver.js';
import {probe} from './demo.js';

const make = (...events) => parseSong(Uint8Array.of(0,0,1,0,1,0,10,0,0,0,...events));
test('header holds separate DAC/FM and PSG descriptors',()=>{
  const song = parseSong(probe);
  assert.deepEqual(song.tracks.map(t=>[t.label,t.pc,t.envelope]),[
    ['DAC',20,null],['FM1',21,null],['PSG1',38,1]
  ]);
  assert.equal(song.origin,'estimated');
});
test('absolute PCs, filename hint and manual override with padding',()=>{
  const b = Uint8Array.of(0,0,1,0,1,0,0x8b,0x13,0xff,0,0,0xf2);
  const s = parseSong(b,'file.1380.sm2');
  assert.equal(s.offset(s.tracks[0].pc),11);
  assert.equal(s.tracks[0].transpose,-1);
  assert.equal(parseSong(b,'bad.ffff.sm2',0x1380).origin,'manual');
});
test('two calls, loop includes first pass',()=>{
  const song=parseSong(probe), c=cursor(song.tracks[1]);
  const trace=Array.from({length:10},()=>step(song,c).pc);
  assert.deepEqual(trace,[21,26,35,37,29,26,35,37,29,34]);
  assert.equal(step(song,c),undefined);
  assert.equal(c.stack.length,0);
});
test('zero loop count wraps at 256',()=>{
  const s=make(0xf7,1,0,10,0,0xf2), c=cursor(s.tracks[0]);
  for(let i=0;i<256;i++) assert.equal(step(s,c).pc,10);
  assert.equal(step(s,c).name,'END');
});
test('jump, DAC, rest and duration-only',()=>{
  const s=make(0xf6,14,0,0xfa,0x81,0x80,4,7,0xf2), c=cursor(s.tracks[0]);
  assert.deepEqual(Array.from({length:5},()=>step(s,c).name),['JUMP','DRUM','REST','DURATION','END']);
});
test('reject malformed data and stop at unknown flags',()=>{
  for(const b of [probe.slice(0,5),probe.slice(0,20),new Uint8Array(64)]) assert.throws(()=>parseSong(b));
  for(const s of [make(0xf0,1),make(0xfa),make(0xe3),make(0xf8,0,0)]) {
    const c=cursor(s.tracks[0]);
    assert.throws(()=>step(s,c));
    assert.equal(c.pc,10);
    assert.equal(c.stack.length,0);
  }
});
const widths=[2,2,2,1,1,2,2,1,2,2,2,2,2,2,1,2,5,1,1,2,1,2,3,5,3,1];
widths.forEach((length,i)=>test('command width $'+(0xe0+i).toString(16),()=>{
  const s=make(0xe0+i,1,2,3,4,0xf2);
  assert.equal(decode(s,10,'FM1').next,10+length);
}));
