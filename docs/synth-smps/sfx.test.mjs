// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseEffect,effectBank} from './sfx.js';
import {cursor,step} from './driver.js';

test('SFX header uses physical slots and can place a voice before the first instruction',()=>{
  const fx=parseEffect(Uint8Array.of(10,128,2,1,128,5,35,128,251,9,...new Uint8Array(25),242));
  assert.equal(fx.base,32768);
  assert.equal(fx.divider,2);
  assert.equal(fx.voice,32778);
  assert.deepEqual(fx.tracks[0],{label:'FM5',control:128,channel:5,pc:32803,transpose:-5,volume:9});
  assert.equal(step(effectBank([fx]),cursor(fx.tracks[0])).name,'END');
});

test('a shared PSG entry requires its own file and can call back across regions',()=>{
  const a=parseEffect(Uint8Array.of(0,0,1,1,128,192,10,128,0,0,248,17,144,242));
  const b=parseEffect(Uint8Array.of(0,0,1,2,128,4,16,144,0,0,128,160,10,128,0,1,242,227));
  assert.equal(b.base,0x9000);
  assert.equal(b.tracks[1].label,'PSG2');
  const state=cursor(b.tracks[1]);
  assert.throws(()=>step(effectBank([b]),state),/Missing SFX/);
  const bank=effectBank([a,b]);
  assert.equal(step(bank,state).name,'CALL');
  assert.equal(step(bank,state).name,'RETURN');
  assert.equal(step(bank,state).name,'END');
  assert.ok(state.stopped);
  assert.throws(()=>bank.regionAt(a.base),/Missing/);
  assert.throws(()=>effectBank([a,a]),/Overlapping/);
});

test('invalid SFX headers, duplicate hardware slots and truncated commands are rejected',()=>{
  assert.throws(()=>parseEffect(Uint8Array.of(0,0,1,2)),/header/);
  assert.throws(()=>parseEffect(Uint8Array.of(0,0,1,1,128,3,10,0,0,0,242)),/slot/);
  assert.throws(()=>parseEffect(Uint8Array.of(0,0,1,2,128,192,16,0,0,0,128,224,16,0,0,0,242)),/slot/);
  const fx=parseEffect(Uint8Array.of(0,0,1,1,128,2,10,0,0,0,248));
  assert.throws(()=>step(effectBank([fx]),cursor(fx.tracks[0])),/Truncated/);
});
