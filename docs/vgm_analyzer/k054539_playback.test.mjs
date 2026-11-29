// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {createK054539Playback} from './k054539_playback.js';
import {renderSource} from '../../tetorica_src/cli/render.js';

function voice(bytes,format,flags=2) {
  const engine = createK054539Playback(18432000,flags);
  const {writeRegister:write,loadSampleMemory} = engine.k054539Target;
  loadSampleMemory(Uint8Array.from(bytes),0,bytes.length);
  write(2,1); write(5,0x1f); write(0x200,format); write(0x22f,1);
  return {engine,write};
}

test('PCM8, little-endian PCM16 and low/high DPCM nibbles reach the end marker', () => {
  const cases = [
    [0,[0,32,224,128],[8192,-8192,0]],
    [4,[0,0,0x78,0x56,0xcc,0xff,0,128],[0x5678,-52,0]],
    [8,[0x10,0x32,0x88],[256,768,1792,0]],
  ];
  for (const [format,rom,expected] of cases) {
    const {engine,write} = voice(rom,format);
    write(0x214,1);
    const {left,right} = engine.processFrames(expected.length);
    assert.deepEqual([...left].map(x=>x*32768*4),expected);
    assert.ok(right.every(x=>x===0));
  }
});

test('mute advances the voice, preserves the queued reverb return and suppresses further sends', () => {
  const {engine,write} = voice([0,64,32,16,128],0,0);
  write(6,16); // first send returns two native ticks later
  write(0x214,1);
  assert.ok(engine.processFrames(1).left[0]>0);
  engine.setChannelMuted(0,true);
  assert.equal(engine.processFrames(1).left[0],0);
  const tail=engine.processFrames(1);
  assert.equal(tail.right[0],0.0625);
  assert.equal(tail.left[0],tail.right[0]);
  engine.setChannelMuted(0,false);
  assert.ok(engine.processFrames(16).left.every(x=>x===0));
});

test('stereo reversal, reverse playback, loop and key-on position latch', () => {
  const {engine,write} = voice([0x80,32,64,0x80],32,7);
  write(12,3); write(8,2); write(0x201,1); write(0x214,1);
  write(12,1); // latched until the next key-on
  const {left,right} = engine.processFrames(4);
  assert.deepEqual([...right],[0.125,0.0625,0.125,0.0625]);
  assert.ok(left.every(x=>x===0));
});

function dualVgm() {
  const commands=[];
  for (let chip=0; chip<2; chip++) {
    commands.push(0x67,0x66,0x8c,12,0,0,chip<<7,4,0,0,0,0,0,0,0,0,32+32*chip,64,128);
    const write=(reg,v)=>commands.push(0xd3,(chip<<7)|(reg>>8),reg&255,v);
    write(0x22f,1);
    for (let ch=0; ch<8; ch++) {
      const base=32*ch;
      write(base+2,1); write(base+5,0x18); write(base+8,1); write(0x201+ch*2,1);
      write(0x214,1<<ch); commands.push(0x61,0,1); write(0x215,1<<ch);
    }
  }
  commands.push(0x66);
  const vgm=Buffer.alloc(256+commands.length);
  vgm.write('Vgm '); vgm.writeUInt32LE(vgm.length-4,4); vgm.writeUInt32LE(0x161,8);
  vgm.writeUInt32LE(204,0x34); vgm.writeUInt32LE(0x40000000+44100*384,0xa0);
  vgm[0x95]=2; vgm.set(commands,256);
  return vgm;
}

test('VGM register and partial ROM block routing isolates all 16 voices of a dual K054539',async () => {
  const vgm=dualVgm();
  for(let index=0; index<16; index++) {
    const id=index<8?'k054539':'k054539-2';
    const {bytes,warnings}=await renderSource(vgm,{mute:[id+'-ch-'+(index%8+1)]});
    assert.deepEqual(warnings,[]);
    for(let segment=0; segment<16; segment++) {
      assert.equal(bytes.subarray(44+1024*segment,44+1024*(segment+1)).some(Boolean),segment!==index);
    }
  }
});

test('legacy 48 kHz and crystal-clock headers render identical stereo PCM on two chips', async () => {
  const vgm = dualVgm();
  vgm.writeUInt32LE(0x40000000 + 18432000, 0xa0);
  const reference = await renderSource(vgm);
  vgm.writeUInt32LE(0x40000000 + 48000, 0xa0);
  const legacy = await renderSource(vgm);
  assert.deepEqual(legacy.warnings, []);
  assert.deepEqual(legacy.bytes, reference.bytes);
});

test('key-on wave previews use the playback sample order and stop at format-specific markers',()=>{
  for(const [rom,mode,start,expected] of [
    [[0,32,224,128],0,0,[8192,-8192]],
    [[0,0,0x78,0x56,0xcc,0xff,0,128],4,0,[0x5678,-52]],
    [[0x10,0x32,0x88],8,0,[256,768,1792]],
    [[0x80,32,64,0x80],32,3,[16384,8192]],
  ]) {
    const {engine}=voice(rom,mode);
    assert.deepEqual(engine.inspection.preview(start,mode),expected);
    assert.equal(engine.inspection.preview(start,mode,1).length,1);
  }
});

test('inspection reproduces the audible register position and key-on start on both chips after rewind',async()=>{
  const {createK054539Cursor}=await import('./k054539_monitor.js');
  for(const index of [0,1]) {
    const cursor=createK054539Cursor(dualVgm(),index);
    for(const ch of [7,0,4]) {
      const frame=index*2048+ch*256+1;
      while(!cursor.seek(frame,false)) { /* bounded replay */ }
      assert.equal(cursor.state.regs[0x22c],1<<ch);
      assert.equal(cursor.starts[ch],0);
      assert.equal(cursor.state.read24(ch*32+12),1);
      assert.equal(cursor.state.preview(cursor.starts[ch],0)[0],(32+32*index)*256);
    }
  }
});
