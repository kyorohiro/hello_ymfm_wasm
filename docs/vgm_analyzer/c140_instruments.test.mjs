// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {scanC140Instruments,c140SampleWav} from './c140_instruments.js';

test('C140 groups key-ons across pitches, voices and loop settings, preserving first-use ROM bytes and chip identity',()=>{
  const data=[];
  const rom=(chip,offset,...bytes)=>data.push(0x67,0x66,0x8d,8+bytes.length,0,0,chip<<7,
    8,0,0,0,offset,0,0,0,...bytes);
  function trigger(chip,voice,mode,step=1){
    const write=(r,v)=>data.push(0xd4,(chip<<7)|(voice>>4),(16*voice+r)&255,v);
    write(2,step);write(7,1);write(9,4);write(5,mode);
  }
  rom(0,1,1,2,3);rom(1,1,0xe1,2,3);
  trigger(0,0,0x90);trigger(1,23,0x88);data.push(0x62);
  trigger(0,23,0x80,9);
  rom(0,5,4);trigger(0,4,0x80);
  rom(0,2,0xff);trigger(0,23,0x80);data.push(0x62,0x66);
  const bytes=Buffer.alloc(256+data.length);
  bytes.write('Vgm ');bytes.writeUInt32LE(0x161,8);bytes.writeUInt32LE(bytes.length-4,4);
  bytes.writeUInt32LE(204,0x34);bytes.writeUInt32LE(12288000+0x40000000,0xa8);bytes.set(data,256);
  const scan=index=>{const cursor=scanC140Instruments(bytes,index);while(!cursor.step()){} return cursor.items;};
  const first=scan(0),second=scan(1);
  assert.equal(first.length,2);assert.equal(second.length,1);
  assert.deepEqual(first.map(h=>[h.time,h.channel,...h.pcm]),[[0,0,256,512,768],[735,23,256,-256,768]]);
  assert.equal(second[0].pcm[0],-320);
  const wav=Buffer.from(c140SampleWav(first[1]));
  assert.equal(wav.readUInt32LE(40),6);
  assert.equal(wav.readInt16LE(46),-256);
  assert.equal(wav.readUInt32LE(24),42667);
  // The missing first byte must not be exported as a supplied 0xff.
  bytes[256+11]=2; // move the first block from offset 1 to 2
  assert.equal(c140SampleWav(scan(0)[0]),null);
});
