// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {createC219Playback} from './c219_playback.js';
import {renderSource} from '../../tetorica_src/cli/render.js';

function keyOn(write,ch,left,right,mode=0x90) {
  const reg=ch*16;
  write(reg,right); write(reg+1,left); write(reg+2,0xff); write(reg+3,0xff);
  write(reg+9,4); write(reg+5,mode);
}

test('C219 fetches swapped ROM bytes, applies mu-law, phase and deterministic noise',()=>{
  const engine=createC219Playback(44100);
  assert.equal(engine.sampleRate(),25056500/288);
  const {loadSampleMemory,writeRegister}=engine.c140Target;
  loadSampleMemory(Uint8Array.of(0xe0,0x20,0,0,0,0,0,0),0,8);
  for (const [mode,value] of [[0x90,8192],[0x91,2048],[0xd1,-2048]]) {
    keyOn(writeRegister,0,255,255,mode);
    const {right}=engine.processFrames(1);
    const interpolated=Math.floor(Math.abs(value)*65534/65536)*Math.sign(value);
    assert.equal(right[0],((interpolated*255)>>9)/32768);
  }
  const noise=()=>{
    engine.reset();
    keyOn(writeRegister,15,255,255,0x8c);
    return engine.processFrames(90);
  };
  const a=noise(), b=noise();
  assert.deepEqual(a,b);
  assert.ok(a.left.some((v,i)=>v*b.right[i]<0));
});

function bankBoundaryVgm() {
  const commands=[];
  for (let chip=0;chip<2;chip++) {
    for (let bank=0;bank<2;bank++) {
      commands.push(0x67,0x66,0x8d,16,0,0,chip<<7,0,0,4,0,0,0,2*bank,0,
        ...Array(8).fill((chip?2:1)*(bank ? -32 : 32)&255));
    }
    const write=(reg,value)=>commands.push(0xd4,(chip<<7)|(reg>>8),reg&255,value);
    write(0x1ff,0); write(0x1f9,1);
    keyOn(write,3,255,0); keyOn(write,4,0,255);
  }
  commands.push(0x61,0xff,0xff,0x66);
  const file=Buffer.alloc(256+commands.length);
  file.write('Vgm '); file.writeUInt32LE(file.length-4,4); file.writeUInt32LE(0x161,8);
  file.writeUInt32LE(204,0x34); file[0x96]=2; file.writeUInt32LE(25056500+0x40000000,0xa8);
  file.set(commands,256);
  return file;
}

test('dual C219 VGM isolates CH4 and CH5 with separate shared banks and chip mutes',async()=>{
  const vgm=bankBoundaryVgm();
  for(const [mute,left,right] of [
    [['c219-2','c219-ch-5'],1,0],
    [['c219','c219-2-ch-4'],0,-1],
    [['c219','c219-2'],0,0],
  ]) {
    const {bytes,warnings}=await renderSource(vgm,{mute,maxSeconds:0.1});
    assert.deepEqual(warnings,[]);
    const wav=Buffer.from(bytes);
    assert.equal(Math.sign(wav.readInt16LE(44+64*4)),left);
    assert.equal(Math.sign(wav.readInt16LE(46+64*4)),right);
  }
});

test('C219 inspection keeps CH4/CH5 bank groups and both chips independent across seeks',async()=>{
  const {createC140Cursor}=await import('./c140_monitor.js');
  for (const chip of [0,1]) {
    const cursor=createC140Cursor(bankBoundaryVgm(),chip);
    for(const time of [0,1000,5]) {
      assert(cursor.seek(time));
      const state=cursor.state;
      for (const ch of [3,4]) {
        assert.equal(state.bankFor(ch),ch===3 ? 0 : 1);
        assert.equal(state.voices[ch].end,8);
        assert.equal(state.voices[ch].playing,true);
        assert.equal(state.sampleAt(state.baseAddress(state.bankFor(ch),0),0),(ch===3?1:-1)*(chip+1)*8192);
      }
    }
  }
});
