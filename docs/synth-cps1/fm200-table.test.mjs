// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {demoFm200,readFm200Table,fm200Levels,fm200Patch} from './sequencer/fm-audition.js';
import {Cps1Score} from './sequencer/score.js';
import {dispatch} from './sequencer/dispatch.js';

test('2.00 keeps zero entries and snapshots whole 32-byte records',()=>{
  for(const size of [0,31,40,8193,8224])
    assert.throws(()=>readFm200Table(new Uint8Array(size)),/32-byte/);
  const input=Buffer.alloc(64);
  input[32]=120;
  const table=readFm200Table(input);
  input.fill(0);
  assert.equal(table[1][0],120);
});

test('2.00 VOL preserves modulators and wraps carrier arithmetic before saturation',()=>{
  const r=demoFm200.slice(0,32);
  r.set([128,240,0,127],12);
  for(let alg=0;alg<8;alg++){
    r[7]=alg;
    const count=[1,1,1,1,2,3,3,4][alg];
    for(const [vol,values] of [[100,[127,11,27,127]],[255,[0,112,127,127]],[128,[127,127,127,126]]]){
      const expected=[128,240,0,127].slice(0,4-count).concat(values.slice(-count));
      assert.deepEqual(fm200Levels(7,r,vol).map(w=>w.value),expected);
    }
  }
});

test('2.00 LFO, sensitivity, route, operator groups and TL follow bus order',()=>{
  const r=demoFm200.slice(0,32);
  r.set([120,1,2,30,17,35,65,60]);
  const {writes}=fm200Patch(1,r,128);
  assert.deepEqual(writes.slice(0,6).map(w=>[w.register,w.value]),
    [[27,2],[24,30],[25,145],[25,35],[57,65],[33,188]]);
  assert.deepEqual(writes.slice(6).map(w=>w.register),
    [65,73,81,89,129,137,145,153,161,169,177,185,193,201,209,217,225,233,241,249,97,105,113,121]);
  r[1]=0;
  assert.deepEqual(fm200Patch(1,r).writes[0],{register:57,value:0});
});

test('2.00 VOL before INSTR, held changes, key mask and missing instrument',()=>{
  const table=demoFm200.slice(0,32);
  table[0]=32;
  const score=new Cps1Score([{slot:'FM1',bytes:Uint8Array.of(
    7,100,24,64,8,0,9,3,0x41,7,127,24,128,8,2,0x41,0x17)}],
    {version:'2.00',fmInstrumentTable:table});
  const active=new Set();
  const frames=[score.stepTick()];
  while(frames.length<100 && !score.ended) frames.push(score.stepTick());
  const events=frames.flatMap(f=>f.instructions).map(row=>dispatch(row,active,'2.00',[],1,1).writes);
  assert.deepEqual(events[0].map(w=>w.value),[0,0,0,27]);
  assert.equal(events[1][0].value,64);
  assert.equal(events[2][1].value,71);
  assert.equal(events[2].at(-4).value,45);
  assert.deepEqual(events[4].map(w=>w.register),[40,48,8]);
  assert.equal(events[4][2].value,32);
  assert.equal(events[5][0].value,18);
  assert.equal(events[6][0].value,135);
  assert.deepEqual(events[7],[{register:8,value:0}]);
  assert.deepEqual(events[8],[]);
});

test('2.00 low PAN bits accumulate and alter the next carrier set until INSTR',()=>{
  const table=demoFm200.slice();
  table[32+13]=22;
  const score=new Cps1Score([{slot:'FM2',bytes:Uint8Array.of(8,1,24,1,24,64,7,100,8,1,0x17)}],
    {version:'2.00',fmInstrumentTable:table});
  const [first,a,b,vol,reload]=score.stepTick().instructions;
  assert.equal(first.fmPatch.algorithm,4);
  assert.equal(a.fmPreview.writes[0].value,5);
  assert.equal(b.fmPreview.writes[0].value,69);
  assert.equal(vol.fmPreview.writes[1].value,49);
  assert.equal(reload.fmPatch.writes[1].value,68);
});
