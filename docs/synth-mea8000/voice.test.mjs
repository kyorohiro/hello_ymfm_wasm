// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {pack,unpack,presets} from './frames.js';
import {Voice} from './voice.js';
test('fields crossing byte boundaries and pitch special code',()=>{
  const frame = {bw:[0,1,2,3],f1:31,f2:31,f3:7,amp:15,duration:3,delta:-1,noise:false};
  assert.deepEqual(pack(frame),[0x1b,255,255,255]);
  assert.deepEqual(unpack(pack(frame)),{bw:[726,309,125,50],hz:[1047,3400,3400,3500],amp:1,noise:false,delta:-1,ms:64});
  assert.equal(pack({...frame,noise:true})[3],0xf0);
});
test('a held note advances at the specified time and sustains the edited final frame',()=>{
  const voice = new Voice();
  voice.setFrames(presets['あ → い'].map(pack));
  voice.start(100);
  const first = Array.from({length:512},()=>voice.sample());
  assert.ok(first.every(Number.isFinite) && first.some(x=>Math.abs(x)>0.02));
  assert.equal(voice.index,0);
  voice.sample();
  assert.equal(voice.index,1);
  voice.setFrames([pack({...presets['あ'][0],amp:0})]);
  for(let i=0;i<2048;i++) voice.sample();
  assert.equal(voice.index,0);
  assert.ok(Math.abs(voice.sample())<0.001);
});
test('editing the sustained frame changes pitch once without another key-on',()=>{
  const v=new Voice();
  const base={...presets['あ'][0], duration:0,delta:0};
  v.setFrames([pack(base)]);
  v.start(65);
  for(let i=0;i<100;i++) v.sample();
  v.setFrames([pack({...base,delta:5})]);
  for(let i=0;i<256;i++) v.sample();
  assert.equal(v.pitch,135);
  assert.equal(v.active,true);
});
