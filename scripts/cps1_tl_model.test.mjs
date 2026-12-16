// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {observeLevels,forecast} from './cps1_tl_model.mjs';

test('operator key masks and carrier roles use register slot order',()=>{
  for(const [bit,reg,threshold] of [[8,96,7],[16,112,4],[32,104,5],[64,120,0]]){
    for(let alg=0;alg<8;alg++){
      const rows=[], write=observeLevels(s=>rows.push(s));
      write(32,alg,0);
      for(let a=96;a<128;a+=8) write(a,1,0);
      write(8,bit,1);
      for(let a=96;a<128;a+=8) write(a,2,2);
      write(null);
      assert.equal(rows.length,1);
      assert.equal(rows[0].reg,reg);
      assert.equal(rows[0].role,alg>=threshold?'carrier':'modulator');
    }
  }
});

test('ignore repeated levels, preserve pan changes and stop at algorithm change or rekey',()=>{
  const rows=[], write=observeLevels(s=>rows.push(s));
  write(32,5,0);
  write(120,10,0);
  write(8,120,1);
  write(120,11,2);
  write(32,197,3);
  write(120,139,4);
  write(120,10,5);
  write(32,7,6);
  write(120,9,7);
  write(8,120,8);
  write(120,8,9);
  write(8,120,10);
  write(120,7,11);
  write(8,0,12);
  write(120,6,13);
  write(null);
  assert.deepEqual(rows.map(r=>r.values),[[10,11,10],[9,8],[8,7]]);
  assert.equal(rows[0].writes,3);
  assert.equal(rows[0].turns,1);
  assert.deepEqual(rows[0].times,[2,5]);
});

test('forecast ignores suffix and distinguishes a reflected step from a sine',()=>{
  const prefix=[4,6,8,10,12,10,8,6,4];
  const p=forecast(prefix);
  assert.deepEqual(p,forecast([...prefix,127,0]));
  assert.deepEqual(p.triangle,prefix.slice(1));
  assert.deepEqual(p.sine,[5,8,11,12,11,8,5,4]);
  assert.equal(forecast([1,2,3,4,5,6,7,8,9]).triangle,undefined);
  assert.equal(forecast([1,2]),null);
});
