// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMameBus} from './trace_cps1_mame.mjs';
import {compareWrites} from './compare_cps1_sequence.mjs';

const header='CPS1CAP 0.289 sf2ce\n';
const log=header+[
  'CPS1BUS 0 999999999999999999 1010 W F000 28',
  'CPS1BUS 1 000000000000000000 1013 R F001 80',
  'CPS1BUS 1 000000000000000000 1016 W F001 0E',
  'CPS1BUS 1 000000000000000001 1019 W F002 81',
  'CPS1BUS 1 000000000000000002 101C R F002 F0',
  'CPS1BUS 1 000010000000000000 101F W F002 11',
  'CPS1BUS 1 000020000000000000 1022 W F004 01',
  'CPS1BUS 1 000030000000000000 1025 W F006 00',
  'CPS1BUS 1 000040000000000000 1028 W F001 0F'
].join('\n');

test('retain access order and raw time across 44100 Hz rounding collisions',()=>{
  const {bus,writes}=parseMameBus('startup\n'+log);
  assert.equal(bus[3].attoseconds,'1000000000000000001');
  assert.deepEqual(bus.slice(6,8).map(e=>e.port),['programBank','okiPin7']);
  assert.deepEqual(writes.map(e=>[e.sample,e.register,e.value,e.busEvent]),[
    [44100,40,14,2],[44100,0,129,3],[44100,0,17,5],[44102,40,15,8]
  ]);
  assert.equal(writes[0].z80Pc,0x1016);
  assert.equal(compareWrites(writes,writes.toReversed().slice(1)).firstWriteMismatch.index,0);
});

test('resolve an address before the requested window, including repeated data writes',()=>{
  const {writes,bus}=parseMameBus(log,2,6);
  assert.equal(bus.length,4);
  assert.equal(writes[0].addressEvent,0);
  assert.equal(writes.length,3);
  assert.equal(parseMameBus(log,8).writes[0].register,40);
});

test('reject corrupt or ambiguous sessions without inventing register addresses',()=>{
  assert.throws(()=>parseMameBus(log.replace('W F000','R F000')),/without address/);
  assert.throws(()=>parseMameBus(log.replace('1019 W F002','1019 W F008')),/port/);
  assert.throws(()=>parseMameBus(log.replace('1 000000000000000001','0 000000000000000001')),/backwards/);
  assert.throws(()=>parseMameBus(log+'\n'+header),/Multiple/);
  assert.throws(()=>parseMameBus(log.replace('F001 0E','F001 0')),/Invalid/);
  assert.throws(()=>parseMameBus(log,2,10),/incomplete/);
});
