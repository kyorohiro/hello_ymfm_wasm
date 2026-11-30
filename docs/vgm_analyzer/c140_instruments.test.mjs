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

test('C219 samples use the group bank at key-on, word addresses and complete swapped ROM pairs',()=>{
  const data=[];
  function block(chip,offset,bytes){
    data.push(0x67,0x66,0x8d,8+bytes.length,0,0,chip<<7,0,0,4,0,
      offset&255,(offset>>8)&255,offset>>16,0,...bytes);
  }
  function write(chip,address,value){
    data.push(0xd4,(chip<<7)|(address>>8),address&255,value);
  }
  function start(chip,ch,mode){
    write(chip,ch*16+7,1);write(chip,ch*16+9,3);write(chip,ch*16+5,mode);
  }
  block(0,2,[2,1,4,3]);block(0,0x20002,[6,5,8,7]);block(1,2,[10,9,12,11]);
  start(0,0,0x84); // Noise has no ROM sample.
  start(0,4,0x80);start(0,7,0x98); // Same group and range; loop/pan do not split the item.
  data.push(0x62);write(0,0x1f9,1); // Alias of the second group's bank register.
  start(0,5,0x80);start(0,5,0x81);start(1,15,0x80);
  block(1,0x20002,[1,2,3]);write(1,0x1f5,1);start(1,15,0x80);
  data.push(0x66);
  const file=Buffer.alloc(256+data.length);
  file.write('Vgm ');file.writeUInt32LE(file.length-4,4);file.writeUInt32LE(0x171,8);
  file.writeUInt32LE(204,0x34);file.writeUInt32LE(44100+0x40000000,0xa8);
  file[0x96]=2;file.set(data,256);
  function items(index){
    const scan=scanC140Instruments(file,index);
    while(!scan.step()){}
    return scan.items;
  }
  const first=items(0),second=items(1);
  assert.deepEqual(first.map(h=>[h.bank,h.start,h.end,h.channel,h.time,h.codec]),[
    [0,2,6,4,0,0],[1,2,6,5,735,0],[1,2,6,5,735,1]]);
  assert.deepEqual([...first[0].pcm],[256,512,768,1024]);
  assert.deepEqual([...first[1].pcm],[1280,1536,1792,2048]);
  assert.deepEqual([...first[2].pcm],[160,192,224,256]);
  assert.deepEqual([...second[0].pcm],[2304,2560,2816,3072]);
  assert.equal(second.length,2);assert.equal(second[1].pcm,null);
  const wav=Buffer.from(c140SampleWav(first[2]));
  assert.equal(wav.readUInt32LE(24),Math.round(25056500/288));
  assert.equal(wav.readUInt32LE(40),8);
  assert.equal(wav.readInt16LE(50),256);
});

test('C352 commit captures both endpoints in ROM order across directions and isolates the second chip',async()=>{
  const {scanC352Instruments}=await import('./c140_instruments.js');
  const commands=[];
  const write=(chip,reg,value)=>commands.push(0xe1,(chip<<7)|(reg>>8),reg&255,value>>8,value&255);
  for(const chip of [0,1]){
    commands.push(0x67,0x66,0x92,12,0,0,chip<<7,4,0,0,0,0,0,0,0,1,2,3,4);
    for(const [ch,start,end,flags] of [[0,3,1,0x4001],[1,1,3,0x4003],[2,0,3,0x4010],[3,1,2,0x6000]]){
      write(chip,ch*8+5,start);write(chip,ch*8+6,end);write(chip,ch*8+3,flags|(chip?8:0));
    }
    commands.push(0x62);
    write(chip,0x202,0);
    write(chip,5,0);write(chip,3,0x4000); // Never committed again.
  }
  commands.push(0x66);
  const file=Buffer.alloc(256+commands.length);
  file.write('Vgm ');file.writeUInt32LE(file.length-4,4);file.writeUInt32LE(0x171,8);
  file.writeUInt32LE(204,0x34);file[0xd6]=144;file.writeUInt32LE(24576000+0x40000000,0xdc);file.set(commands,256);
  for(const chip of [0,1]){
    const scan=scanC352Instruments(file,chip);while(!scan.step()){}
    assert.equal(scan.items.length,1);
    const item=scan.items[0];
    assert.deepEqual([item.address,item.time,item.start,item.end,item.channel],[1,735*(chip+1),3,1,0]);
    assert.deepEqual([...item.directions],['Reverse','Ping-pong']);
    assert.deepEqual([...item.pcm],chip?[64,96,128]:[512,768,1024]);
    assert.equal(Buffer.from(c140SampleWav(item)).readUInt32LE(40),6);
  }
});
