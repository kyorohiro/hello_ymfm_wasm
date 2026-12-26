// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {prepareGameboySongSource} from '../synth-dmg/song_preview.js';
import {sequenceVgm} from './sequence_vgm.js';
import {compareWrites} from './vgm_compare.js';

const calls=[[[22,128]],[[6,128],[7,240],[7,240]],[[8,1],[32,9]],[[9,7]]];
const load=events=>prepareGameboySongSource(sequenceVgm(events));
test('ordered comparison keeps duplicate writes and reports swapped writes by PLAY',async()=>{
  const source=await load(calls);
  assert.equal(compareWrites(calls,source).matched,7);
  const edited=structuredClone(calls);
  edited[2].reverse();
  const diff=compareWrites(edited,source);
  assert.equal(diff.matched,5);
  assert.deepEqual(diff.differences.map(d=>[d.index,d.a.play,d.a.reg,d.b.reg]),[[5,2,32,8],[6,2,8,32]]);
  assert.equal(compareWrites(edited,source,'ram').matched,1);
  assert.equal(compareWrites(edited,source,'pulse2').matched,5);
  assert.equal(compareWrites(edited,source,'noise').actualCount,0);
});
test('one sample drift survives gzip and loop metadata does not repeat writes',async()=>{
  const bytes=sequenceVgm(calls);
  new DataView(bytes.buffer).setUint32(0x1c,0x100-0x1c,true);
  bytes[0x100+4*3+1]++;
  const diff=compareWrites(calls,await prepareGameboySongSource(gzipSync(bytes)));
  assert.equal(diff.loop,true);
  assert.equal(diff.vgmSamples-diff.sequenceSamples,1);
  assert.equal(diff.matched,4);
  assert.deepEqual(diff.differences.map(d=>[d.a.play,d.b.sample-d.a.sample]),[[2,1],[2,1],[3,1]]);
});
test('counts extra writes on either side and caps details without hiding timing-only differences',async()=>{
  const longer=[...calls,Array(20).fill([7,0])];
  const more=compareWrites(calls,await load(longer));
  assert.equal(more.differences.length,6);
  assert.equal(more.actualCount,27);
  assert.equal(more.differences[0].a,undefined);
  const less=compareWrites(longer,await load(calls));
  assert.equal(less.expectedCount,27);
  assert.equal(less.differences[0].b,null);
  const tail=compareWrites(calls,await load([...calls,[]]));
  assert.deepEqual(tail.differences,[]);
  assert(tail.vgmSamples>tail.sequenceSamples);
});
