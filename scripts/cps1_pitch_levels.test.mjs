// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const probe = fileURLToPath(new URL('./cps1_pitch_probe.mjs', import.meta.url));
const batches = JSON.parse(execFileSync(process.execPath, [probe,'--pitch-levels']));
function levels(name, channel, early=false) {
  const batch = batches.find(b=>b.name==='gates256-'+name && b.early===early);
  return batch.pitchKeys[channel].filter(([,r])=>r>=96).map(([,r,v])=>[r-channel,v]);
}
const slots = (...values)=>values.map((v,i)=>[96+8*(i%4),v]);

test('1941 writes TL on INSTR and VOL only, even across a full-range slide',()=>{
  assert.deepEqual(levels('scale-slide',0,true),slots(11,22,33,44,11,22,33,75));
  assert.deepEqual(levels('scale-slide',7,true),slots(11,22,33,44,42,53,64,75));
});

test('SF2CE negative bend changes attack TL after low-byte pitch wrap',()=>{
  assert.deepEqual(levels('direct0',1),slots(17,28,41,88, 17,28,41,88, 17,28,41,87, 17,28,41,87));
});

test('SF2CE upper KC $3A scales like the same key in octave 3 across all scale nibbles',()=>{
  for(let ch=0;ch<8;ch++){
    const writes = levels('all-scales',ch);
    assert.equal(writes.length,12);
    assert.deepEqual(writes.slice(0,4),writes.slice(8));
    assert.notDeepEqual(writes.slice(0,4),writes.slice(4,8));
  }
  assert.deepEqual(levels('direct96',3).slice(0,4),slots(16,23,30,72));
});

test('SF2CE TL follows the initial pitch of each glide without per-step rewrites',()=>{
  assert.deepEqual(levels('scale-slide',1),slots(16,19,22,59, 16,19,22,59, 17,28,41,88));
});

const tied = JSON.parse(execFileSync(process.execPath, [probe,'--tie-levels']));
function tiedFM1(mode, early=false) {
  return tied.find(b=>b.name==='gates256-tie-'+mode && b.early===early).pitchKeys[0];
}

test('1941 applies VOL with the algorithm active at that instruction during tie',()=>{
  const levelsAtChange = mode=>tiedFM1(mode,true)
    .filter(([t,r])=>t===6 && r>=96 && r<128).map(([,r,v])=>[r,v]);
  assert.deepEqual(levelsAtChange('before'),slots(11,22,33,127, 127,127,127,127));
  assert.deepEqual(levelsAtChange('after'),slots(42,53,64,75, 127,127,127,127));
});

test('SF2CE changes algorithm and MUL during a tied rest but waits for NOTE to write TL',()=>{
  assert.deepEqual(tiedFM1('before'),tiedFM1('after'));
  const writes = tiedFM1('rest');
  assert.deepEqual(writes.filter(([t,r])=>t===6 && (r===32 || r===64)),[[6,32,207],[6,64,8]]);
  assert.deepEqual(writes.filter(([t,r])=>t>=6 && t<=9 && r>=96 && r<128),
    [96,104,112,120].map(r=>[9,r,127]));
});

test('tied instrument swaps keep the old operator key mask until a fresh attack',()=>{
  for(const early of [true,false]){
    for(const mode of ['instrument','before','after','slide','rest']){
      assert.deepEqual(tiedFM1(mode,early).filter(([,r,v])=>r===8 && v),
        [[0,8,72],[mode==='rest'?30:27,8,120]]);
    }
    assert.deepEqual(tiedFM1('repeat',early).filter(([,r])=>r===64),[[0,64,1],[6,64,1]]);
  }
});
