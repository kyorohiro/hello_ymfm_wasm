// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {modulationTotals,observeModulation,modulationReport} from './cps1_fm_modulation.mjs';

test('PM and AM have independent latches and require sensitivity and a matching keyed slot',()=>{
  const m=modulationTotals(), write=observeModulation(m);
  write(1,2,0);
  write(0x19,0xff,1);
  write(0x19,0x20,2);
  write(0x38,0x31,3);
  write(8,0x10,4);
  write(0xa8,0x80,5);
  assert.equal(m.pmConfigured,0);
  write(1,0,6);
  assert.equal(m.pmConfigured,1);
  assert.equal(m.amConfigured,0);
  write(0xb0,0x80,7);
  write(0xb0,0x80,8);
  assert.equal(m.amConfigured,1);
  write(0x19,0x80,9);
  write(8,0x10,10);
  assert.equal(m.pmConfigured,1);
  assert.equal(m.amConfigured,2);
});

test('held changes mask unused bits and exclude key-off, inactive operators and first observations',()=>{
  const m=modulationTotals(), write=observeModulation(m);
  write(8,0x20,0);
  write(0x30,0,1);
  write(0x30,3,700);
  write(0x30,4,1406);
  write(0x68,10,1407);
  write(0x68,12,1408);
  write(0x70,10,1409);
  write(0x70,11,1410);
  write(8,0,1411);
  write(0x30,8,1412);
  assert.deepEqual(m.heldChanges,{kc:0,kf:1,tl:1});
  assert.equal(modulationReport(m).kfIntervals.count,2);
  assert.deepEqual(m.kfIntervals,[699,706]);
});

test('four direction changes count once per gate and KC breaks a KF series',()=>{
  const m=modulationTotals(), write=observeModulation(m,'fixture');
  write(0x28,16,0);
  write(0x30,0,0);
  write(8,120,1);
  for(let i=0;i<4;i++) write(0x30,i%2?4:8,2+i);
  write(0x28,17,6);
  write(0x30,8,7);
  assert.equal(m.reversals.kf,0);
  for(let i=0;i<8;i++) write(0x30,i%2?8:4,8+i);
  assert.equal(m.reversals.kf,1);
  assert.equal(m.examples.kf.sample,12);
  assert.equal(m.withChanges.kf,1);
});
