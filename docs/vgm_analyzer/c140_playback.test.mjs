// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {createC140Playback} from './c140_playback.js';
import {renderSource} from '../../tetorica_src/cli/render.js';

function voice(write, channel, right, bank, mode) {
  const register = channel * 16;
  write(register, right ? 255 : 0);
  write(register+1, right ? 0 : 255);
  write(register+2, 0x80);
  write(register+4, bank);
  write(register+9, 4);
  write(register+5, mode);
}

test('System 2 and System 21 decode bank lines, linear and compressed PCM', () => {
  for (const banking of [0,1]) {
    for (const compressed of [false,true]) {
      const engine = createC140Playback(21390,banking);
      assert.equal(engine.sampleRate(),12288000/288);
      const {loadSampleMemory,writeRegister} = engine.c140Target;
      loadSampleMemory(Uint8Array.of(0,0x21),0,0x100000);
      loadSampleMemory(Uint8Array.of(0,0xe1),0x80000,0x100000);
      voice(writeRegister,0,false,0x10,compressed ? 0x88 : 0x80);
      const sample = compressed ? (banking ? -320 : 320) : (banking ? -31 : 33)*256;
      assert.equal(engine.processFrames(4).left[3],((sample*255)>>9)/32768);
      writeRegister(5,0);
      assert.equal(engine.processFrames(1).left[0],0);
    }
  }
  assert.throws(()=>createC140Playback(12288000,2),/banking type/);
});

test('two C140s keep ROM, stereo and channel mutes independent in rendered VGM',async () => {
  const commands = [];
  for (let chip=0;chip<2;chip++) {
    commands.push(0x67,0x66,0x8d,12,0,0,chip<<7,4,0,0,0,0,0,0,0,
      ...Array(4).fill(chip ? 0xe0 : 0x20));
    const write = (reg,value)=>commands.push(0xd4,(chip<<7)|(reg>>8),reg&255,value);
    voice(write,0,false,0,0x90);
    voice(write,23,true,0,0x90);
  }
  commands.push(0x61,0,1,0x66);
  const vgm = Buffer.alloc(256+commands.length);
  vgm.write('Vgm '); vgm.writeUInt32LE(vgm.length-4,4); vgm.writeUInt32LE(0x161,8);
  vgm.writeUInt32LE(204,0x34); vgm.writeUInt32LE(12288000+0x40000000,0xa8);
  vgm.set(commands,256);
  for (const [mute, left, right] of [
    [['c140-2','c140-ch-24'],1,0],
    [['c140','c140-2-ch-1'],0,-1],
    [['c140','c140-2'],0,0],
  ]) {
    const {bytes,warnings} = await renderSource(vgm,{mute});
    assert.deepEqual(warnings,[]);
    assert.ok(bytes.length >= 44+256*4);
    const wav = Buffer.from(bytes);
    assert.equal(Math.sign(wav.readInt16LE(44+64*4)),left);
    assert.equal(Math.sign(wav.readInt16LE(46+64*4)),right);
  }
});

test('inspection follows per-chip ROM, latched addresses and natural voice ends through a backward seek', async () => {
  const {createC140Cursor} = await import('./c140_monitor.js');
  const commands=[];
  for (let chip=0;chip<2;chip++) {
    commands.push(0x67,0x66,0x8d,12,0,0,chip<<7,4,0,0,0,0,0,0,0,
      ...Array(4).fill(chip ? 0xe1 : 0x21));
    const write=(reg,value)=>commands.push(0xd4,(chip<<7)|(reg>>8),reg&255,value);
    voice(write,23,true,0,chip ? 0x98 : 0x80);
    write(23*16+9,2); // Programmed for the next trigger.
  }
  commands.push(0x61,100,0,0x66);
  const vgm=Buffer.alloc(256+commands.length);
  vgm.write('Vgm ');vgm.writeUInt32LE(0x161,8);vgm.writeUInt32LE(204,0x34);
  vgm.writeUInt32LE(12288000+0x40000000,0xa8);vgm.set(commands,256);
  for(let chip=0;chip<2;chip++) {
    const cursor=createC140Cursor(vgm,chip);
    for(const frame of [1,20,1]) {
      while(!cursor.seek(frame,false,3)) { /* resume bounded scan */ }
      const {voices,sampleAt,regs}=cursor.state;
      assert.equal(voices[23].end,4);
      assert.equal(voices[23].playing,frame===1 || chip===1);
      assert.equal(sampleAt(1,regs[23*16+5]),chip ? -320 : 33*256);
    }
  }
});
