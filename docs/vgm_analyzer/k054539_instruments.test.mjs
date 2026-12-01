// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {scanK054539Instruments,scanK054539Gallery} from './k054539_instruments.js';
import {instrumentWav} from './pcm_instrument_samples.js';

function song(rom,mode,start,size=rom.length){
  const commands=[];
  for(let chip=0;chip<2;chip++){
    commands.push(0x67,0x66,0x8c,8+rom.length,0,0,chip<<7,size,0,0,0,0,0,0,0,...rom);
    const write=(r,v)=>commands.push(0xd3,(chip<<7)|(r>>8),r&255,v);
    write(0x22f,1);write(12,start);write(0x200,mode);write(0x201,1);
    commands.push(0x62);write(0x214,1);write(0x214,1);
  }
  commands.push(0x66);
  const file=Buffer.alloc(256+commands.length);
  file.write('Vgm ');file.writeUInt32LE(file.length-4,4);file.writeUInt32LE(0x171,8);
  file.writeUInt32LE(204,0x34);file.writeUInt32LE(48000+0x40000000,0xa0);
  file[0x95]=4;file.set(commands,256);return file;
}
function capture(file,index=0){
  const scan=scanK054539Instruments(file,index);
  while(!scan.step()){}
  assert.equal(scan.items.length,1);return scan.items[0];
}
test('extract one pass in chip order, omitting the marker even when looping is enabled',()=>{
  for(const [rom,mode,start,marker,pcm] of [
    [[0,32,224,128],0,0,3,[8192,-8192]],
    [[0,128,0xcc,255,0x78,0x56,0,0],36,6,0,[0x5678,-52]],
    [[0x10,0x32,0x88],8,0,2,[256,768,1792]],
    [[0x88,0x21,0xf3,0],40,3,0,[-256,768,1280,1536]],
  ]){
    for(const index of [0,1]){
      const item=capture(song(rom,mode,start),index);
      assert.equal(item.time,735*(index+1));assert.equal(item.marker,marker);
      assert.deepEqual([...item.pcm],pcm);
      const wav=Buffer.from(instrumentWav(item));
      assert.equal(wav.readUInt32LE(40),pcm.length*2);
      assert.equal(wav.readInt16LE(wav.length-2),pcm.at(-1));
    }
  }
});
test('missing byte in a 16-bit marker and a fully supplied markerless ROM have distinct statuses',()=>{
  const partial=capture(song([0,0,0xff,0xff,0],4,0,8));
  assert.equal(partial.reason,'Incomplete ROM data');assert.equal(partial.pcm,null);
  const complete=capture(song([0,1,2,3],0,0));
  assert.equal(complete.reason,'End marker not found');assert.equal(complete.pcm,null);
});

test('gallery groups the same ROM range and preserves both audition directions',()=>{
  const commands=[];
  const write=(r,v)=>commands.push(0xd3,r>>8,r&255,v);
  const rom=[128,32,16,64,128];
  commands.push(0x67,0x66,0x8c,8+rom.length,0,0,0,rom.length,0,0,0,0,0,0,0,...rom);
  write(0x22f,1);write(12,0);write(44,4);write(0x202,32);
  write(5,0x11);write(37,0x1f);write(0x214,3);commands.push(0x62,0x66);
  const file=Buffer.alloc(256+commands.length);
  file.write('Vgm ');file.writeUInt32LE(file.length-4,4);file.writeUInt32LE(0x171,8);
  file.writeUInt32LE(204,0x34);file.writeUInt32LE(48000,0xa0);file.set(commands,256);
  const scan=scanK054539Gallery(file,0);while(!scan.step()){}
  assert.equal(scan.items.length,1);
  const card=scan.items[0];
  assert.deepEqual([card.low,card.high],[1,3]);
  assert.deepEqual(card.variants.map(v=>[v.direction,...v.pcm]),[[1,8192,4096,16384],[-1,16384,4096,8192]]);
  assert.equal(scan.byVoice.get('1/0/0/1'),card);assert.equal(scan.byVoice.get('1/4/0/-1'),card);
});
