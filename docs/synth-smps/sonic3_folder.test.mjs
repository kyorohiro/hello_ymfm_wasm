// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {lockOnSources,sonic3Drums,sonic3Folder,sonic3Music} from './sonic3_folder.js';

test('DAC sections retain individual rates when using one file',()=>{
  const entry='Compr = DPCM\r\nFile = DAC\\DAC_81.bin\r\nRate = ';
  const drums=sonic3Drums('[81]\n'+entry+'0x04 ; fast\n[82]\n'+entry+'0x10');
  assert.equal(drums.get(1).file,'DAC/DAC_81.bin');
  assert.equal(drums.get(2).file,drums.get(1).file);
  assert.deepEqual([...drums.values()].map(d=>d.rate),[4,16]);
  assert.throws(()=>sonic3Drums('[81]\n[81]'),/duplicate/);
  assert.throws(()=>sonic3Drums('[81]\nFile = ../other.bin'),/path/);
  assert.throws(()=>sonic3Drums('[81]\n'+entry+'0x100'),/rate/);
  assert.throws(()=>sonic3Drums('[82]\nCompr = DPCM'),/Invalid DPCM/);
});

test('Sonic 3 bank spans require one owner in the same bank',()=>{
  const driver=new Uint8Array(7168);
  driver[0xb4a]=1;
  const bytes=base=>Uint8Array.of(0xd8,0x17,1,0,1,128,10,base,0,0,0xf2);
  const entries=[['01 A.s3k',bytes(128)],['02 B.s3k',bytes(129)],['03 C.s3k',bytes(129)]];
  const {songs,bankAt}=sonic3Music(driver,entries);
  const owner=songs.get(0x81);
  assert.equal(bankAt(owner,0x8100,1).buffer,entries[1][1].buffer);
  assert.throws(()=>bankAt(owner,0x810a,2),/Missing/);
  assert.throws(()=>sonic3Music(driver,[...entries,entries[0]]),/duplicate/);
  driver[0xb4a]=0;
  assert.throws(()=>sonic3Music(driver,entries).bankAt(owner,0x8100,1),/ambiguous/);
});

test('Sonic 3 folder ignores prototype paths and rejects conflicting drivers',async()=>{
  const file=new Blob([new Uint8Array(7168)]);
  await assert.rejects(sonic3Folder([['Proto/Z80Drv.bin',file]]),/Missing/);
  await assert.rejects(sonic3Folder([['Z80Drv.bin',file]]),/retail/);
  await assert.rejects(sonic3Folder([['Z80Drv.bin',file],['z80drv.bin',file]]),/Duplicate/);
});

test('Sonic & Knuckles keeps sparse drum IDs and separate retail bank addresses',async()=>{
  const ini='[9C]\n[B2]\nCompr = DPCM\nFile = DAC/DAC_B2.bin\nRate = 0x10\n[C4]';
  assert.deepEqual([...sonic3Drums(ini,true).keys()],[0x32]);
  assert.throws(()=>sonic3Drums(ini),/Invalid DPCM/);
  assert.throws(()=>sonic3Drums('[9C]\nRate = 0x10',true),/Invalid DPCM/);
  const driver=new Uint8Array(7168);
  driver[0xb65+0x32]=0x1c;
  const entries=[['33 test.s3k',Uint8Array.of(0xd8,0x17,1,0,1,128,10,128,0,0,0xf2)]];
  assert.throws(()=>sonic3Music(driver,entries),/Invalid/);
  const item=sonic3Music(driver,entries,true).songs.get(0xb3);
  assert.equal(item.bankId,0x1c);
  assert.equal(item.knuckles,true);
  await assert.rejects(sonic3Folder([['Z80Drv_Final.bin',driver]]),/retail/);
  await assert.rejects(sonic3Folder([['Z80Drv_Final.bin',driver],['Z80Drv.bin',driver]]),/one retail/);
});

test('Lock-on resolves music and samples independently and shares the $18/$2E header',()=>{
  const cart=knuckles=>({knuckles,driver:new Uint8Array(7168),songs:new Map(),drums:new Map()});
  const sk=cart(true),s3=cart(false);
  for(let id=1;id<=0x33;id++) {
    const base=0x8000+16*(id===0x2e?0x18:id);
    sk.driver[0xb65+id-1]=id===1?0x59:0x1d;
    sk.driver.set([base&255,base>>8],0x1618+2*(id-1));
    if(id!==0x2e) sk.songs.set(id+128,{bankId:0x1d,base,bytes:new Uint8Array(1)});
    s3.songs.set(id+128,{bankId:9,base,bytes:new Uint8Array(1)});
  }
  for(let id=1;id<=68;id++) {
    sk.driver[0xd6+id]=id===2?0x51:0x14;
    s3.driver[0xdc+id]=0x11;
    for(const cart of [sk,s3]) cart.drums.set(id,{file:'DAC/DAC_81.bin'});
  }
  const {songs,drums}=lockOnSources(sk,s3);
  assert.equal(songs.size,50);
  assert.ok(songs.has(0x98) && !songs.has(0xae));
  assert.equal(songs.get(129).bytes,s3.songs.get(129).bytes);
  assert.equal(songs.get(129).bankId,0x59);
  assert.equal(s3.songs.get(129).bankId,9);
  assert.equal(drums.get(1).file,'SK/DAC/DAC_81.bin');
  assert.equal(drums.get(2).file,'S3/DAC/DAC_81.bin');
  assert.throws(()=>lockOnSources(s3,sk),/labelled/);
  s3.driver[0xde]++;
  assert.throws(()=>lockOnSources(sk,s3),/DAC/);
  sk.driver[0x1618]++;
  assert.throws(()=>lockOnSources(sk,s3),/song/);
  sk.driver[0x1618]--;
  s3.songs.delete(129);
  assert.throws(()=>lockOnSources(sk,s3),/song/);
});
