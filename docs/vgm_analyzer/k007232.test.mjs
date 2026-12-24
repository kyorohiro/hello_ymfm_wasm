// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createK007232Playback} from './k007232_playback.js';
import {scanK007232Instruments} from './k007232_monitor.js';
import {selectPlaybackConfiguration} from './playback_core.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';

test('trigger reads, independent gains, initial delay, mute and loop',()=>{
  const core=createK007232Playback(3579545);
  const {loadSampleMemory,writeRegister:w}=core.k007232Target;
  loadSampleMemory([65,63,70,128],0,4);
  for(const b of [0,6]){w(b,224);w(b+1,15);}
  w(19,100);w(13,2);w(31,5);w(11,0);
  core.setChannelMuted(1,true);
  const first=core.processFrames(129);
  assert.ok(first.left.every(x=>x*32768===255));
  assert.ok(first.right.every(x=>x===0));
  core.setChannelMuted(1,false);
  const {left,right}=core.processFrames(4);
  assert.deepEqual(Array.from(left,x=>x*32768),[-255,1530,0,0]);
  assert.deepEqual(Array.from(right,x=>x*32768),[-100,600,100,-100]);
  assert.equal(core.inspection.active(0),false);
  assert.equal(core.inspection.active(1),true);
});

test('bank changes while active, bounds and reset',()=>{
  assert.throws(()=>createK007232Playback(0),RangeError);
  const core=createK007232Playback(3579545);
  const {loadSampleMemory,writeRegister:w}=core.k007232Target;
  assert.throws(()=>loadSampleMemory([65],1,1),RangeError);
  loadSampleMemory([65],0,131073);
  loadSampleMemory([62],131072,131073);
  w(31,4);w(127,5);
  assert.equal(core.inspection.active(0),false);
  w(5,0);
  assert.equal(core.processFrames(1).left[0]*32768,255);
  w(20,1);
  assert.equal(core.processFrames(1).left[0]*32768,-510);
  core.reset();
  assert.equal(core.inspection.active(0),false);
  assert.equal(core.inspection.rom[0],65);
});

test('VGM 1.72 dual ROM routing and missing terminator',()=>{
  const bytes=Buffer.alloc(256);
  bytes.write('Vgm ');bytes.writeUInt32LE(0x172,8);
  bytes.writeUInt32LE(204,0x34);bytes.writeUInt32LE(3579545+0x40000000,0xe8);
  const commands=[];
  for(const i of [0,1]){
    commands.push(0x67,0x66,0x94,10,0,0,i<<7,32,0,0,0,0,0,0,0,65+i,i?63:128,
      0x41,(i<<7)+31,5);
  }
  const data=Buffer.concat([bytes,Buffer.from([...commands,0x61,0,1,0x66])]);
  data.writeUInt32LE(data.length-4,4);
  assert.equal(selectPlaybackConfiguration(new Ym2612VGM(data)).parts.filter(p=>p.kind==='k007232').length,2);
  for(const i of [0,1]){
    const scan=scanK007232Instruments(data,i);
    while(!scan.step()){}
    assert.equal(scan.items.length,1);
    assert.deepEqual(scan.items[0].pcm,i?null:Int16Array.of(512));
  }
});
