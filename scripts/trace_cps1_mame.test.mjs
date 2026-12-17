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
  assert.equal(bus[0].register,0x28);
  assert.equal(bus[0].addressEvent,0);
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

test('retain vector and last read across a slice, clear stale reads on next vector',()=>{
  const trace=header+[
    '0038 V 0038 7E','0039 S 4019 08','0054 S 401A 00','005A W F000 14',
    '005F W F001 2A','0038 V 0038 7E','0040 W F002 81'
  ].map(row=>'CPS1BUS 0 000000000000000000 '+row).join('\n');
  const {bus,writes}=parseMameBus(trace);
  assert.deepEqual(bus.slice(0,3).map(e=>[e.access,e.port]),
    [['R','vectorRead'],['R','scoreRead'],['R','scoreRead']]);
  assert.equal(writes.length,2);
  assert.equal(writes[0].vectorEvent,0);
  assert.equal(writes[0].lastScoreReadEvent,2);
  assert.equal(writes[0].lastScoreAddress,0x401a);
  assert.equal(writes[1].vectorEvent,5);
  assert.equal(writes[1].lastScoreReadEvent,undefined);
  assert.equal(writes[1].lastScoreAddress,undefined);
  assert.deepEqual(parseMameBus(trace,4,5).writes,[writes[0]]);
  for(const bad of ['V 8000','S F002','W 0038','R 0038'])
    assert.throws(()=>parseMameBus(trace.replace('V 0038',bad)),/Unexpected CPS1 port/);
});

test('RAM stores retain vector context and leave the YM latch and chip trace intact',()=>{
  const trace=header+['W F000 28','V 0038 7E','W D000 03','W D7FF 01','W F001 0E']
    .map(row=>'CPS1BUS 0 000000000000000000 0040 '+row).join('\n');
  const {bus,writes}=parseMameBus(trace);
  assert.equal(bus[2].port,'workRam');
  assert.equal(bus[3].vectorEvent,1);
  assert.equal(writes.length,1);
  assert.equal(writes[0].register,0x28);
  for(const bad of ['R D000','W CFFF','W D800'])
    assert.throws(()=>parseMameBus(trace.replace('W D000',bad)),/Unexpected CPS1 port/);
});
