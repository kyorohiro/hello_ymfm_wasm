// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {scanX1010Instruments,x1010InstrumentWav} from './x1_010_instruments.js';

test('first-use ROM coverage, channel/pitch deduplication and wave/envelope revisions',()=>{
  const commands=[];
  function write(address,value){commands.push(0xc8,address>>8,address&255,value);}
  function upload(bytes){
    const n=bytes.length+8;
    commands.push(0x67,0x66,0x91,n&255,n>>8,0,0,0,16,0,0,0,0,0,0,...bytes);
  }
  function play(channel,status){write(channel*8,0);write(channel*8,status);}
  upload([32]);write(5,255);play(0,1);
  upload(new Array(4096).fill(192));play(0,1);
  write(13,255);write(10,32);play(1,1);
  write(0x1000,64);write(128,0xf0);write(5,1);write(2,0);write(3,2);play(0,3);
  write(10,77);write(13,1);play(1,3);
  write(128,0x0f);play(1,3);
  write(0x1000,32);play(1,3);
  commands.push(0x66);
  const buffer=Buffer.alloc(256+commands.length);
  buffer.write('Vgm ');buffer.writeUInt32LE(buffer.length-4,4);buffer.writeUInt32LE(0x171,8);
  buffer.writeUInt32LE(204,0x34);buffer.writeUInt32LE(16000000,0xd8);buffer.set(commands,256);
  const scan=scanX1010Instruments(buffer);
  while(!scan.step()){}
  const [partial,pcm,left,right,revised]=scan.items;
  assert.equal(scan.items.length,5);
  assert.equal(x1010InstrumentWav(partial),null);
  const sample=new DataView(x1010InstrumentWav(pcm).buffer);
  assert.equal(sample.getInt16(44,true),-16384);
  assert.equal(sample.getUint32(40,true),8192);
  assert.equal(revised.bytes[0],32);assert.equal(left.bytes[0],64);
  for(const [item,side] of [[left,0],[right,1]]){
    const wav=new DataView(x1010InstrumentWav(item).buffer);
    assert.equal(wav.getUint16(22,true),2);
    assert(wav.getInt16(44+2*side,true)>0);
    assert.equal(wav.getInt16(44+2*(1-side),true),0);
  }
});
