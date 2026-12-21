// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {demoFm350,fm350VolumeWrites} from './sequencer/fm-audition.js';
import {assembleSong} from './sequencer/assembler.js';
import {Cps1Score} from './sequencer/score.js';
import {dispatch} from './sequencer/dispatch.js';

test('3.50 TL bias crosses the midpoint, aliases bit 7 and leaves unweighted slots at baseline within each half',()=>{
  const record=demoFm350.slice(0,40);
  record.set([2,0,0x70,2,0,0,2,0,0x10,2,0,0x30],8);
  const levels=bias=>fm350VolumeWrites(0,record,127,0,bias).map(w=>w.value);
  assert.deepEqual(levels(0),[31,18,19,23]);
  assert.deepEqual(levels(63),[18,18,18,18]);
  assert.deepEqual(levels(64),[17,17,17,17]);
  assert.deepEqual(levels(127),[4,17,16,12]);
  assert.deepEqual(levels(255),levels(127));
});

test('3.50 score dispatches patch before attack and combines master and VOL only on carriers',()=>{
  const options={version:'3.50',base:0x4000,fmInstrumentTable:demoFm350};
  const source='TRACK FM2\nINSTR 1\nOCTAVE 3\nVOL 107\nMASTER_VOL 114\nTL_BIAS 0\nNOTE 13, 1\nEND';
  const score=Cps1Score.fromBinary(assembleSong(source,options),options);
  const audible=new Set();
  const batches=score.stepTick().instructions.map(row=>dispatch(row,audible,'3.50',[]).writes);
  assert.equal(batches[0].length,22);
  assert.deepEqual(batches.slice(1,-1),[[],[],[],[]]);
  assert.deepEqual(batches.at(-1).map(w=>[w.register,w.value]),
    [[97,16],[105,127],[113,60],[121,127],[41,62],[49,0],[8,121]]);
});

test('3.50 key response uses both KC curves and saturates high levels',()=>{
  const patch=demoFm350.slice(0,40);
  patch.set([1,15,0,1,143,0,120,0,0,2,0,0],8);
  const levels=kc=>fm350VolumeWrites(0,patch,127,kc,0).map(w=>w.value);
  assert.deepEqual(levels(0),[17,46,127,18]);
  assert.deepEqual(levels(64),[32,31,127,18]);
  assert.deepEqual(levels(126),[46,17,127,18]);
});
