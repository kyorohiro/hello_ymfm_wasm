// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {soundBank,saveSounds,restoreSounds} from './sonic3_sounds.js';
import {stream} from './sonic3_player.js';

function fixture() {
  const a={file:'DAC/DAC_01.bin',rate:8,bytes:Uint8Array.of(0x11,0x99)};
  const b={file:'DAC/DAC_02.bin',rate:20,bytes:Uint8Array.of(0x11)};
  const folder={driver:new Uint8Array(7168),shared:new Uint8Array(875),
    drums:new Map([[1,a],[2,b],[3,{...a,rate:3}]])};
  folder.sounds=soundBank(folder);
  return folder;
}

test('changing one request keeps sibling rates and original source data isolated',()=>{
  const f=fixture(),sound=f.sounds.get('dac:129');
  const first=f.drums.get(1),cached=stream(first);
  assert.equal(sound.files.size,2);
  sound.assign(2);
  assert.equal(sound.preview().rate,8);
  assert.equal(f.drums.get(1),first);
  sound.apply();
  assert.equal(f.drums.get(1).bytes,f.drums.get(2).bytes);
  assert.notEqual(stream(f.drums.get(1)),cached);
  assert.equal(f.drums.get(3).bytes,first.bytes);
  assert.equal(f.drums.get(3).rate,3);
  sound.draft[1]=0;
  const previous=stream(f.drums.get(1));
  sound.apply();
  assert.ok(stream(f.drums.get(1)).times.at(-1)>previous.times.at(-1));
  assert.equal(f.drums.get(2).rate,20);
  sound.restore();
  sound.apply();
  assert.deepEqual(stream(f.drums.get(1)),cached);
  assert.deepEqual(saveSounds(f),[]);
});

test('custom DPCM and a different pending sample survive the project manifest',()=>{
  const f=fixture(),sound=f.sounds.get('dac:131');
  sound.replace(Uint8Array.of(1,2,3));
  sound.apply();
  sound.assign(2);
  const copy=fixture();
  restoreSounds(copy,JSON.parse(JSON.stringify(saveSounds(f))));
  const restored=copy.sounds.get('dac:131');
  assert.deepEqual(copy.drums.get(3).bytes,Uint8Array.of(1,2,3));
  assert.equal(restored.preview().file,'DAC/DAC_02.bin');
  restored.discard();
  assert.equal(restored.preview().rate,3);
  assert.deepEqual(restored.preview().bytes,Uint8Array.of(1,2,3));
});

test('invalid assignments cannot create empty, oversized or dangling requests',()=>{
  const f=fixture(),key='dac:129',sound=f.sounds.get(key);
  for(const applied of [[0,0],[4,1],[1,256],[1,10,0],[0,10,-1],Array(65538).fill(0)])
    assert.throws(()=>restoreSounds(f,[{key,applied}]),/Invalid sound/);
  for(const size of [0,65536]) assert.throws(()=>sound.replace(new Uint8Array(size)),/DPCM/);
  assert.equal(sound.dirty,false);
});
