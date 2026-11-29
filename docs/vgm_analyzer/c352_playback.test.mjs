// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {createC352Playback} from './c352_playback.js';
import {renderSource} from '../../tetorica_src/cli/render.js';

function voice(write,ch,front,rear,mode=0x4006) {
  const reg=8*ch;
  write(reg,front); write(reg+1,rear); write(reg+2,65535);
  write(reg+6,3); write(reg+3,mode);
}

test('key strobes, phase inversion, stereo rear fold and clock divider',()=>{
  const engine=createC352Playback(24576000,144);
  assert.equal(engine.sampleRate(),24576000/576);
  const {writeRegister:write,loadSampleMemory}=engine.c352Target;
  loadSampleMemory(Uint8Array.of(64,64,64,64),0,4);
  voice(write,31,0,65535,0x4206);
  assert.ok(engine.processFrames(16).left.every(x=>x===0));
  write(0x202,0);
  const {left,right}=engine.processFrames(400);
  assert.ok(left[399]<0 && right[399]>0);
  write(31*8+3,0xa006); write(0x202,0);
  assert.ok(engine.processFrames(80).right.every(x=>x===0));
});

function fixture(disableRear=false,dual=true) {
  const commands=[];
  for(let chip=0;chip<(dual?2:1);chip++) {
    const data=chip?224:32;
    commands.push(0x67,0x66,0x92,12,0,0,chip<<7,4,0,0,0,0,0,0,0,data,data,data,data);
    const write=(reg,val)=>commands.push(0xe1,(reg>>8)|(chip<<7),reg&255,val>>8,val&255);
    voice(write,0,0xff00,0);
    voice(write,31,0,0x00ff);
    write(0x202,0);
  }
  commands.push(0x61,0xff,0xff,0x66);
  const file=Buffer.alloc(256+commands.length);
  file.write('Vgm ');file.writeUInt32LE(file.length-4,4);file.writeUInt32LE(0x171,8);
  file.writeUInt32LE(204,0x34);file[0xd6]=144;
  file.writeUInt32LE(24576000+(dual?0x40000000:0)+(disableRear?0x80000000:0),0xdc);
  file.set(commands,256);return file;
}

test('dual VGM ROM blocks, CH1 front left, CH32 rear right and rear-disable header',async()=>{
  for (const [rearOff,mute,l,r] of [
    [false,['c352-2'],1,1],[false,['c352','c352-2-ch-1'],0,-1],
    [false,['c352-2','c352-ch-32'],1,0],[true,['c352-2'],1,0],
    [false,['c352','c352-2'],0,0],
  ]) {
    const {bytes,warnings}=await renderSource(fixture(rearOff),{mute,maxSeconds:.1});
    assert.deepEqual(warnings,[]);
    const wav=Buffer.from(bytes);
    assert.equal(Math.sign(wav.readInt16LE(44+400*4)),l);
    assert.equal(Math.sign(wav.readInt16LE(46+400*4)),r);
  }
});
