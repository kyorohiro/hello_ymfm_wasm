// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {observeGlides,predictGlide} from './cps1_glide.mjs';
import {opmPitchFromSteps} from '../docs/js/soundchip_pitch.js';

function fixture(){
  const rows=[], write=observeGlides(row=>rows.push(row));
  let time=0;
  const gate=(mask=120)=>write(8,mask|2,time);
  function point(raw){
    time+=706;
    write(42,opmPitchFromSteps(raw>>2).keyCode,time-1);
    write(50,raw&255,time);
  }
  return {rows,write,gate,point};
}

test('signed ramps preserve fractional carry over octave boundaries',()=>{
  for(const step of [-230,90]){
    const {point,gate,rows}=fixture();
    gate();
    const raw=Array.from({length:18},(_,i)=>12*256*3+(i-4)*step);
    raw.forEach(point);
    assert.equal(rows.length,1);
    const {points,channel}=rows[0];
    assert.equal(channel,3);
    assert.deepEqual(points.map(v=>v.pitch),raw.slice(0,9));
    const p=predictGlide(points.slice(0,5));
    assert.deepEqual(p.integer,raw.slice(5,9));
    assert.deepEqual(p.time,points.slice(5).map(v=>v.time));
    assert.notDeepEqual(p.chip.map(v=>v>>2),p.integer.map(v=>v>>2));
  }
});

test('prefix restarts on equal values and turns, suffix may reverse',()=>{
  const {point,gate,rows}=fixture();
  gate();
  const values=[6,6,7,6,5,4,3,4,4,5,6];
  values.forEach(point);
  assert.deepEqual(rows[0].points.map(v=>v.pitch),values.slice(2));
});

test('key boundaries and ambiguous or invalid KC prevent splicing',()=>{
  const {point,gate,rows,write}=fixture();
  gate();
  for(let i=0;i<8;i++) point(i);
  gate(0);
  point(8);
  gate();
  for(let i=0;i<8;i++) point(i);
  gate();
  for(let i=0;i<8;i++) point(i);
  write(42,3,18000);
  write(50,8,18001);
  for(let i=0;i<8;i++) point(i);
  write(42,0,24000);
  point(8);
  assert.equal(rows.length,0);
});

test('KF-only writes use prior KC and distinguish rounding from accumulation',()=>{
  const {gate,write,rows}=fixture();
  write(42,0,0);
  gate();
  [0,1,3,4,6,7,9,10,12].forEach((v,i)=>write(50,v,i*707));
  const p=predictGlide(rows[0].points.slice(0,5));
  assert.deepEqual(p.integer,[8,10,12,14]);
  assert.deepEqual(p.fractional,[8,9,11,12]);
});
