// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {observeArticulation,nextBoundary} from './cps1_articulation.mjs';
import {opmPitchFromSteps} from '../docs/js/soundchip_pitch.js';

function fixture(onRelease){
  const rows=[], write=observeArticulation(row=>rows.push(row),onRelease);
  function pitch(value,time){
    write(42,opmPitchFromSteps(value>>2).keyCode,time-1);
    write(50,value&255,time);
  }
  return {rows,write,pitch};
}

test('a shorter final step across an octave preserves either direction',()=>{
  for(const sign of [1,-1]){
    const {rows,write,pitch}=fixture();
    write(8,122,0);
    const base=12*256*3-200*sign;
    for(let i=0;i<=4;i++) pitch(base+i*100*sign,10+i*706);
    pitch(base+445*sign,3540);
    write(8,1,3600); // other channel
    pitch(base+445*sign,4700); // identical rewrite
    write(8,2,5000);
    write(null,null,6000);
    assert.equal(rows.length,1);
    const r=rows[0];
    assert.equal(r.keys,0);
    assert.equal(r.steps,4);
    assert.equal(r.step,100*sign);
    assert.equal(r.shortened,true);
    assert.equal(r.stable,1460);
    assert.equal(r.end.time,3540);
  }
});

test('a release and the subsequent attack remain visible across a ramp',()=>{
  const {rows,write,pitch}=fixture();
  write(8,122,0);
  for(let i=0;i<5;i++){
    if(i===2) write(8,2,1200);
    pitch(256+i*64,10+700*i);
  }
  write(8,122,2810);
  write(null,null,6000);
  assert.equal(rows[0].offs,1);
  assert.equal(rows[0].keys,1);
  assert.equal(rows[0].end.mask,0);
  assert.equal(rows[0].end.nextOn,2810);
  assert.equal(rows[0].stable,0);
});

test('a mask rewrite is counted even if the key mask is unchanged',()=>{
  const {rows,write,pitch}=fixture();
  write(8,122,0);
  for(let i=0;i<5;i++){
    if(i===3) write(8,122,1800);
    pitch(300+i*65,10+700*i);
  }
  write(42,8,3000); // KC-only change limits observed stability
  write(null,null,9000);
  assert.equal(rows[0].keys,1);
  assert.equal(rows[0].offs,0);
  assert.equal(rows[0].stable,190);
});

test('reject time gaps and reserved KC, and never infer stability past EOF',()=>{
  for(const kind of ['gap','reserved','eof']){
    const {rows,write,pitch}=fixture();
    for(let i=0;i<5;i++){
      if(i===2 && kind==='reserved') write(42,3,1300);
      pitch(500+i*64,10+700*i+(kind==='gap' && i>=2?201:0));
    }
    write(null,null,3300);
    if(kind==='eof') assert.equal(rows[0].stable,490);
    else assert.equal(rows.length,0);
  }
});

test('directional landing retains attack KF including both low bits',()=>{
  const {rows,write,pitch}=fixture();
  pitch(269,10);
  write(8,122,30);
  for(let i=1;i<=5;i++) pitch(269+100*i,1000+700*i);
  pitch(781,5200);
  write(null,null,6000);
  const {first,last,step,end}=rows[0];
  assert.equal(first.attackPitch,269);
  assert.equal(nextBoundary(last.pitch,step,first.attackPitch),end.pitch);
  assert.equal(nextBoundary(781,-100,269),525);
  assert.equal(nextBoundary(524,-100,269),269);
  assert.equal(nextBoundary(781,100,269),1037);
});

test('prefix selection counts stopped runs and excludes new attacks in bus order',()=>{
  for(const kind of ['stop','rekey','continue','short','late']){
    const releases=[];
    const {write,pitch,rows}=fixture(row=>releases.push(row));
    write(8,122,0);
    for(let i=0;i<=4;i++) pitch(1000-100*i,10+700*i);
    write(8,2,2810);
    if(kind==='rekey') write(8,122,2810);
    if(kind!=='stop') pitch(kind==='short'?550:500,kind==='late'?3711:3510);
    if(kind==='continue') pitch(400,4210);
    write(null,null,6000);
    assert.equal(releases.length,1);
    assert.equal(releases[0].full,kind==='continue'?2:0);
    assert.equal(releases[0].shortened,kind==='short');
    if(kind==='continue') assert.equal(rows[0].fullAfterOff,2);
    if(kind==='short') assert.equal(rows[0].fullAfterOff,0);
  }
});
