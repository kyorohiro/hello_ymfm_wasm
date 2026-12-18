// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {observePatchOrder,patchTiming} from './cps1_patch_order.mjs';
import {demoFm425,fm425Patch,fm425VolumeWrites} from '../docs/synth-cps1/sequencer/fm-audition.js';

test('normalize channel and pan while distinguishing TL, shape and key masks',()=>{
  const rows=[], write=observePatchOrder(row=>rows.push(row));
  for(const ch of [0,7]){
    write(8,ch);
    for(const w of [...fm425Patch(ch,demoFm425,ch?128:64).writes,...fm425VolumeWrites(ch,demoFm425)]) write(w.register,w.value);
    write(40+ch,64);
    write(48+ch,ch?232:12);
    write(8,120+ch);
  }
  assert.equal(rows[0].full,rows[1].full);
  assert.equal(rows[1].complete,true);
  assert.equal(rows[1].bySlot,false);
  assert.deepEqual(rows[1].pitch,[40,48]);
  write(8,7);
  write(103,33);
  write(8,127);
  assert.equal(rows[2].signature,rows[1].signature);
  assert.notEqual(rows[2].full,rows[1].full);
  assert.equal(rows[2].programmed,false);
  assert.equal(rows[2].kf,232);
  write(8,7);
  write(8,71);
  assert.notEqual(rows[3].signature,rows[2].signature);
});

test('require known state and an explicit release, reject duplicate or reversed groups',()=>{
  const rows=[],write=observePatchOrder(r=>rows.push(r));
  write(8,0);write(8,120);
  for(const w of fm425Patch(0,demoFm425).writes) write(w.register,w.value);
  write(40,32);write(48,0);write(8,120);
  assert.equal(rows.length,0);
  for(const pattern of [[64,64],[96,128],[128,64],[64,128,96]]){
    write(8,0);
    for(const a of pattern) write(a,1);
    write(8,120);
  }
  assert.deepEqual(rows.map(r=>r.grouped),[false,false,false,true]);
  assert.equal(rows[3].complete,false);
});

test('estimate skipped positions using only full batches and separate TL timing',()=>{
  const stats=patchTiming(), write=observePatchOrder(stats.add);
  const patch=[...fm425Patch(0,demoFm425).writes,...fm425VolumeWrites(0,demoFm425)];
  for(const start of [0,200]){
    write(8,0,start);
    for(const [i,{register,value}] of patch.entries()){
      if(start && [2,3,22].includes(i)) continue;
      const offset=i<21?i*3:90+(i-21)*12;
      write(register,value,start+offset);
    }
    write(40,16,start+127);
    write(48,0,start+128);
    write(8,120,start+130);
  }
  const {groups,timing,predictions}=stats.report();
  assert.deepEqual(groups.dtMul,{present:6,unknown:4,repeated:2,missing:2});
  assert.deepEqual(groups.tl,{present:7,unknown:4,repeated:3,missing:1});
  assert.equal(timing.completeSpan.n,1);
  assert.equal(timing.completeSpan.p50,126);
  assert.equal(timing.lastToKey.p50,4);
  assert.equal(timing.shape3.p50,9);
  assert.equal(timing.level2.p50,24);
  assert.deepEqual(predictions.shape,{unit:3,pairs:1,byPosition:1,byWrite:0});
  assert.deepEqual(predictions.level,{unit:12,pairs:1,byPosition:1,byWrite:0});
});

test('no timing calibration without complete windows, preserve simultaneous writes',()=>{
  const stats=patchTiming(), write=observePatchOrder(stats.add);
  for(const {register,value} of fm425Patch(0,demoFm425).writes) write(register,value,0);
  write(40,16,0);write(48,0,0);
  for(const addresses of [[64,80],[80,64]]){
    write(8,0,1);
    for(const reg of addresses) write(reg,30,2);
    write(8,120,3);
  }
  const {groups,timing,predictions}=stats.report();
  assert.deepEqual(groups.dtMul,{present:2,unknown:0,repeated:0,missing:2});
  assert.deepEqual(timing.shape2,{n:1,p10:0,p50:0,p90:0,zero:1});
  assert.deepEqual(predictions,{});
});
