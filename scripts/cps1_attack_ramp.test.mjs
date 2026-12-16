// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {observeAttackRamps} from './cps1_attack_ramp.mjs';
import {opmPitchFromSteps} from '../docs/js/soundchip_pitch.js';

function collect({gap=4,limit=44,startGap=900,delay=700,tail=1412,
                  program=false,refresh=false,direction=1,offset=0}={}){
  const rows=[];
  const write=observeAttackRamps(row=>rows.push(row),limit,startGap);
  const pitch=(p,t)=>{
    write(42,opmPitchFromSteps(p>>2).keyCode,t-gap);
    write(50,p&255,t);
  };
  const base=12*256*3+17;
  pitch(base,60);
  write(8,2,100);
  write(0x41,27,101); // another channel
  write(0x62,22,102); // TL alone is not an instrument marker
  if(program) write(0x52,7,110);
  if(refresh) pitch(base,170);
  write(8,122,200);
  pitch(base+100*direction,200+delay);
  pitch(base+200*direction,900+delay);
  pitch(base+256*direction+offset,1600+delay);
  write(null,null,1600+delay+tail);
  return rows;
}

test('short attack ramps preserve inherited fine pitch across octave boundaries',()=>{
  for(const direction of [1,-1]){
    const [r]=collect({direction});
    assert.equal(r.attackKF,17);
    assert.equal(r.endKF,17);
    assert.equal(r.full,2);
    assert.equal(r.step,direction*100);
    assert.equal(r.inherited,true);
    assert.equal(r.patch,false);
  }
});

test('program writes do not force landing KF or imply a pitch rewrite',()=>{
  const [r]=collect({program:true,offset:18});
  assert.equal(r.inherited,true);
  assert.equal(r.patch,true);
  assert.equal(r.endKF,35);
  assert.equal(collect({refresh:true})[0].inherited,false);
});

test('pairing, attack delay and stable tail thresholds are inclusive',()=>{
  assert.equal(collect({limit:4}).length,1);
  assert.equal(collect({limit:3}).length,0);
  assert.equal(collect({delay:901}).length,0);
  assert.equal(collect({delay:901,startGap:901}).length,1);
  assert.equal(collect({tail:1411}).length,0);
});

test('KC-only movement is retained and a key command splits the gate',()=>{
  for(const mode of ['complete','interrupt','kcOnly']){
    const rows=[];
    const write=observeAttackRamps(r=>rows.push(r));
    write(40,0,0);
    write(48,0,0);
    write(8,0,1);
    write(8,120,2);
    write(48,100,702);
    write(48,200,1402);
    if(mode==='interrupt') write(8,0,1500);
    write(40,1,2102);
    if(mode!=='kcOnly') write(48,0,2104);
    write(8,0,4000);
    assert.equal(rows.length,mode==='complete'?1:0);
  }
});
