// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createYmz280bPlayback} from './ymz280b_playback.js';
import {renderSource} from '../../tetorica_src/cli/render.js';

test('PCM16 reads little-endian words and loops at the exclusive end',()=>{
  const engine = createYmz280bPlayback(16934400);
  const {writeRegister:w,loadSampleMemory} = engine.ymz280bTarget;
  loadSampleMemory(Uint8Array.of(0,16,1,128),0,4);
  w(0xff,128); w(0,255); w(2,128); w(3,8);
  w(0x62,4); w(0x63,4); w(1,0xf1);
  const samples = engine.processFrames(5);
  assert.deepEqual([...samples.left].map(v=>v*131072),[0,4096,-32767,4096,-32767]);
  assert.deepEqual(samples.left,samples.right);
});

test('ADPCM loops restore the predictor and step, including after a voice mute',()=>{
  const engine = createYmz280bPlayback(16934400);
  const {writeRegister:w,loadSampleMemory} = engine.ymz280bTarget;
  loadSampleMemory(Uint8Array.of(0x77,0xa8),0,2);
  w(0xff,128); w(0,255); w(2,128); w(3,1);
  w(0x61,1); w(0x62,2); w(0x63,2); w(1,0xb0);
  const initial = engine.processFrames(10);
  assert(initial.left.some(Boolean)); assert(!initial.right.some(Boolean));
  const first = engine.processFrames(4);
  engine.setChannelMuted(0,true);
  assert(!engine.processFrames(4).left.some(Boolean));
  engine.setChannelMuted(0,false);
  assert.deepEqual(first.left,engine.processFrames(4).left);
});

test('VGM routes ROM and writes to independent chips and all 16 mute targets',async()=>{
  const commands=[];
  for(let chip=0;chip<2;chip++){
    commands.push(0x67,0x66,0x86,10,0,0,chip<<7,2,0,0,0,0,0,0,0,32+chip,64);
    const write=(reg,value)=>commands.push(chip?0xad:0x5d,reg,value);
    write(0xff,128);
    for(let ch=0;ch<8;ch++){
      const base=ch*4;
      write(base,255);write(base+2,255);write(base+3,8);
      write(base+0x62,2);write(base+0x63,2);
      write(base+1,0xd1);commands.push(0x61,0,1);
      write(base+1,0);commands.push(0x61,0,1);
    }
  }
  commands.push(0x66);
  const data=Buffer.alloc(256+commands.length);
  data.write('Vgm ');data.writeUInt32LE(data.length-4,4);data.writeUInt32LE(0x161,8);
  data.writeUInt32LE(204,0x34);data.writeUInt32LE(0x40000000+16934400,0x68);
  data.set(commands,256);
  for(let index=0;index<16;index++){
    const id=index<8?'ymz280b':'ymz280b-2';
    const {bytes,warnings}=await renderSource(data,{mute:[id+'-ch-'+(1+index%8)]});
    assert.deepEqual(warnings,[]);
    for(let segment=0;segment<16;segment++){
      const start=44+4*(512*segment+10);
      assert.equal(bytes.subarray(start,start+400).some(Boolean),segment!==index);
    }
  }
});

test('monitor advances to the playback address across fractional waits, loop wraps and natural ends',()=>{
  for (const mode of [1,2,3]) for (const loop of [false,true]) {
    const audio=createYmz280bPlayback(16934400), monitor=createYmz280bPlayback(16934400);
    for (const core of [audio,monitor]) {
      const w=core.ymz280bTarget.writeRegister;
      w(0xff,128);w(0,139);w(0x61,2);w(0x62,10);w(0x63,14);
      w(1,128+(mode<<5)+(loop?16:0));
    }
    for (const frames of [1,2,19,101,7,2048]) {
      audio.processFrames(frames);
      monitor.inspection.advance(frames);
      const a=audio.inspection.voices[0],b=monitor.inspection.voices[0];
      assert.equal(b.position,a.position);
      assert.equal(b.playing,a.playing);
    }
  }
});
