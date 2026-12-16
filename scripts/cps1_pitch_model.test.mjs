// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {pitchWindows,predict,triangle} from './cps1_pitch_model.mjs';
import {opmPitchFromSteps} from '../docs/js/soundchip_pitch.js';

test('KC gaps, octave crossing and the two low bus bits survive reconstruction',()=>{
  const windows=[];
  const write=pitchWindows(w=>windows.push(w));
  write(8,0x7a,0);
  for(let i=0;i<128;i++){
    const {keyCode,keyFraction}=opmPitchFromSteps((i+2)*64%6144+63);
    write(0x2a,keyCode|128,i*707);
    write(0x32,keyFraction*4+3,i*707);
  }
  assert.equal(windows.length,1);
  assert.equal(windows[0].channel,3);
  assert.deepEqual(windows[0].values,Array.from({length:64},(_,i)=>(i+3)*256-1));
});

test('retrigger, release, missing KC, invalid KC and time gaps split windows',()=>{
  const windows=[];
  const write=pitchWindows(w=>windows.push(w));
  let time=0;
  function run(n){
    for(let i=0;i<n;i++) write(48,i,time+=707);
  }
  write(8,120,0);
  run(64);
  write(40,0,time);
  run(63);
  write(8,0,time);
  run(64);
  write(8,120,time);
  run(63);
  write(8,120,time);
  run(63);
  write(40,3,time);
  run(1);
  write(40,0,time);
  run(63);
  time+=707;
  run(64);
  assert.equal(windows.length,1);
  assert.equal(windows[0].start,time-63*707);
});

test('signed triangle folds, wraps and predicts a held-out cycle',()=>{
  assert.deepEqual([-16384,0,16384,32768,49152,65536].map(triangle),[-16384,0,16384,0,-16384,0]);
  const values=Array.from({length:64},(_,i)=>8000+triangle(1024+i*6400)/128);
  const fit=predict(values);
  assert.deepEqual(fit.triangle,values);
  assert.deepEqual(fit.grid,values);
  assert.deepEqual(predict(values.slice(0,48).concat(Array(16).fill(0))),fit);
});

test('sine control and uninformative prefixes',()=>{
  const values=Array.from({length:64},(_,i)=>Math.round(9000+256*Math.sin(i*Math.PI/4)));
  assert.deepEqual(predict(values).sine,values);
  assert.equal(predict(Array(48).fill(0).concat(1)),null);
  assert.equal(predict([0,1]),null);
});
