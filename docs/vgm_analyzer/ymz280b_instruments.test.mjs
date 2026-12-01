// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {scanYmz280bInstruments,decodeYmz280bInstrument} from './ymz280b_instruments.js';

test('inventory follows the first key edge and ROM contents across channels and pitches',()=>{
  const commands=[];
  const write=(r,v)=>commands.push(0x5d,r,v);
  const rom=(offset,bytes)=>commands.push(0x67,0x66,0x86,bytes.length+8,0,0,0,8,0,0,0,offset,0,0,0,...bytes);
  function play(ch,pitch,mode){
    const b=ch*4;
    write(b, pitch);write(b+0x61,1);write(b+0x62,2);write(b+0x63,4);
    write(b+1,0x90+(mode<<5));commands.push(0x61,10,0);write(b+1,0);
  }
  write(0xff,128);
  rom(0,[1,2]);play(0,255,2); // A hole in the last two bytes
  rom(2,[3,4]);play(3,255,2);play(7,127,2);
  rom(7,[9]);play(1,31,2); // Unrelated ROM writes do not duplicate an instrument
  play(4,127,1);play(5,127,3);
  write(0xff,192);write(0x86,1);write(0x87,8);play(2,63,2);
  commands.push(0x66);
  const file=Buffer.alloc(256+commands.length);
  file.write('Vgm ');file.writeUInt32LE(file.length-4,4);file.writeUInt32LE(0x161,8);
  file.writeUInt32LE(204,0x34);file.writeUInt32LE(16934400,0x68);file.set(commands,256);
  const scan=scanYmz280bInstruments(file);
  while(!scan.step()){}
  assert.deepEqual(scan.items.map(h=>[h.mode,h.channel,h.time]),[[2,0,0],[2,3,10],[1,4,40],[3,5,50],[2,2,60]]);
  const [partial,pcm8,adpcm,pcm16,updated]=scan.items;
  assert.equal(decodeYmz280bInstrument(partial),null);
  assert.deepEqual([...decodeYmz280bInstrument(pcm8).pcm],[256,512,768,1024]);
  assert.equal(pcm8.rate,44100);assert.equal(pcm8.loop,true);
  assert.equal(decodeYmz280bInstrument(adpcm).pcm.length,8);
  assert.deepEqual([...decodeYmz280bInstrument(pcm16).pcm],[513,1027]);
  assert.deepEqual([...decodeYmz280bInstrument(updated).pcm],[256,2048,768,1024]);
});
