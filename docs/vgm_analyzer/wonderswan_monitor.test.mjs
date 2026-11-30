// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createWonderSwanVoiceCursor} from './wonderswan_monitor.js';

test('cursor restores wave RAM, sweep, noise and streamed CH2 DAC writes at a partial wait',()=>{
  const header=readFileSync(new URL('../../test/fixtures/wonderswan-tone.vgm',import.meta.url)).subarray(0,256);
  const commands=[0xbc,15,1,0xc6,0,64,0xa1,0xbc,12,0xff,0xbc,13,0,0xbc,14,0x15,
    0xbc,16,0xef,0xbc,20,9,0x67,0x66,0,4,0,0,0,128,255,0,64,
    0x90,0,0x21,0,9,0x91,0,0,1,0,0x92,0,0x11,0x2b,0,0,
    0x93,0,0,0,0,0,1,4,0,0,0,0x61,20,0,0xbc,16,15,0x66];
  const bytes=Buffer.concat([header,Buffer.from(commands)]);
  bytes.writeUInt32LE(bytes.length-4,4);
  const cursor=createWonderSwanVoiceCursor(bytes);
  for (const [time,expected] of [[8,[128,255,0]],[4,[128,255]]]) {
    const voices=cursor.read(time);
    assert.deepEqual(voices.map(v=>v.mode),['Wave','Voice PCM','Sweep','Noise']);
    assert.deepEqual(voices[0].samples.slice(0,2),[1,10]);
    assert.deepEqual(voices[1].samples,expected);
    assert.equal(voices[1].balance,'1× / ½×');
    assert.equal(voices[2].detail,'-1 / 2.7 ms');
    assert.equal(voices[3].detail,'Type 5 · Running');
  }
  assert(cursor.read(20).every(v=>v.mode==='Wave'));
});

test('CH3 sweep pitch history matches WASM register readback across reversal and rewind',async()=>{
  const {wonderSwanSweepFixture}=await import('../../test/helpers/wonderswan_sweep_fixture.mjs');
  const {WonderSwan}=await import('../../tetorica_src/runtime/wonderswan.js');
  const {default:moduleFactory}=await import('../generated/wonderswan_wasm.js');
  const wasmBinary=readFileSync(new URL('../generated/wonderswan_wasm.wasm',import.meta.url));
  const chip=await WonderSwan.create({moduleFactory,moduleOptions:{wasmBinary}});
  const {buffer,setup}=wonderSwanSweepFixture();
  const cursor=createWonderSwanVoiceCursor(buffer,false,true),expected=[];
  try{
    for(const [reg,value] of setup)chip.writeRegister(0x80+reg,value);
    for(let frame=0;frame<88200;frame+=90){
      if(frame===44100)chip.writeRegister(0x8c,252);
      chip.generateStereoView(90);
      expected.push(2048-(chip.readRegister(0x84)|(chip.readRegister(0x85)<<8)));
    }
    for(const end of [22050,44100,70560,17640,88200]){
      let voices;while(!(voices=cursor.read(end))){}
      const sweep=voices[2].sweep;
      assert.equal(sweep.period,expected[end/90-1]);
      assert.equal(sweep.hz,3072000/(32*sweep.period));
      for(let i=Math.max(0,end/90-245);i<end/90;i++)assert.equal(cursor.pitch[i%245],expected[i]);
    }
    assert(expected[489]<expected[244] && expected[783]>expected[489]);
  }finally{chip.dispose();}
});

test('CH3 sweep keeps its phase through gates and merges byte writes into the swept register',async()=>{
  const {wonderSwanSweepFixture}=await import('../../test/helpers/wonderswan_sweep_fixture.mjs');
  const header=Buffer.from(wonderSwanSweepFixture().buffer.subarray(0,256));
  // One sweep step per 64 core ticks, 117.6 VGM frames at the default clock.
  const events=[
    [0,[[4,254],[5,7],[12,3],[13,0],[16,0x44],[17,8]]],
    [118,[[16,0x40]]], [500,[[16,0x44]]], [560,[[17,0]]], [800,[[17,8]]],
    [858,[[5,2]]], [976,[[12,250]]], [1094,[[4,0x42]]],
  ];
  const bytes=[];let previous=0;
  for(const [time,writes] of events){
    if(time>previous)bytes.push(0x61,(time-previous)&255,(time-previous)>>8);
    for(const [reg,value] of writes)bytes.push(0xbc,reg,value);
    previous=time;
  }
  bytes.push(0x61,118,0,0x66);
  const buffer=Buffer.concat([header,Buffer.from(bytes)]);
  buffer.writeUInt32LE(buffer.length-4,4);buffer.writeUInt32LE(1212,0x18);
  const cursor=createWonderSwanVoiceCursor(buffer);
  for(const [frame,freq] of [[117,2046],[118,1],[500,1],[800,1],[857,1],[858,513],
    [976,519],[1094,578],[1212,572],[118,1]]){
    assert.equal(cursor.read(frame)[2].frequency,String(freq),'frame '+frame);
  }
});
