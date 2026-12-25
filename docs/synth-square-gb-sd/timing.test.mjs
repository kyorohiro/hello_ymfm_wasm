// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {markerCalls,lengthUnits,readTable,createPulseUpdates} from './timing.js';

test('E7 boundary predictions retain half units',()=>{
  assert.deepEqual(markerCalls(128,[12,12,12,12]),[1,3,7,9,13]);
  assert.deepEqual(markerCalls(128,Array.from({length:13},(_,i)=>i)),
    [1,97,169,217,249,285,309,325,343,355,363,369,373,375]);
  assert.throws(()=>markerCalls(0,[0]));
  assert.throws(()=>lengthUnits(13));
});
test('independent cursors and trigger high byte on negative pitch carry',()=>{
  const next=createPulseUpdates({period:0x706,
    volume:{bytes:Uint8Array.of(1,242,1,146,0,0,81),address:0x5100},
    vibrato:{bytes:Uint8Array.of(3,128,1,127,0,0,82),address:0x5200}});
  const calls=Array.from({length:15},next);
  assert.deepEqual(calls[2],[[8,134],[9,6],[7,242],[9,135]]);
  assert.deepEqual(calls[5],[[7,146],[9,135]]);
  assert.deepEqual(calls[8],[[7,242],[9,135]]);
  assert.deepEqual(calls[11],[[8,133],[9,7],[7,146],[9,135]]);
  assert.deepEqual(calls[14],calls[2]);
  assert.equal(calls.flat().length,16);
});
test('reject malformed or unverified table operations',()=>{
  for(const bytes of [[],[1],[0,0],[0,255,80],[0,0,81],[0,3,81]]){
    assert.throws(readTable(Uint8Array.from(bytes),0x5100,'volume'));
  }
  const t={bytes:Uint8Array.of(2,255),address:0};
  const next=createPulseUpdates({period:0,volume:t,vibrato:t});
  next();next();assert.throws(next,/overflow/);
});
