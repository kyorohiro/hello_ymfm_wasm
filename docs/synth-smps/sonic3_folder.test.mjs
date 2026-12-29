// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {sonic3Drums,sonic3Folder,sonic3Music} from './sonic3_folder.js';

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
