// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createOki6295Cursor} from './oki6295_monitor.js';

import {bankedSong} from '../../scripts/fixtures/oki6295_banked_vgm.mjs';
test('accepted starts retain the sample, attenuation and original ROM across bank switches and overwrites',()=>{
  const c = createOki6295Cursor(bankedSong());
  c.seek(0);
  const first = c.hits[0];
  assert.equal(first.bytes()[0], 0x33);
  c.seek(4410);
  assert.equal(c.hits[0],first); // Busy voice ignored simultaneous retrigger.
  const second = c.hits[1];
  assert.deepEqual([first.sample,second.sample,second.attenuation,second.address],[0,0,2,0x40400]);
  c.seek(48510);
  assert.equal(first.bytes()[0],0x33);
  assert.equal(second.bytes()[0],0xbb);
  assert.equal(c.chip.voices[1].playing,false);
});

test('instrument export preserves the trigger-time ROM image and full inclusive sample',async()=>{
  const {scanOkiInstruments,okiSampleWav}=await import('./oki6295_instruments.js');
  const scan=scanOkiInstruments(bankedSong());
  while(!scan.step()){}
  const [a,b]=scan.items;
  assert.equal(scan.items.length,2);
  assert.deepEqual([a.time,b.time,a.start,b.stop,b.address],[0,4410,1024,2047,0x40400]);
  assert.equal(b.rom.length,0x80000);assert.equal(b.rom[0x40400],0xbb);
  assert.equal(b.rom[0x50000],255);
  const wav=okiSampleWav(b);
  assert.equal(wav.length,44+1024*2*2);
  assert.deepEqual(wav,okiSampleWav({...b,attenuation:8}));
});

test('active-bank ROMs reproduce both hits with a flat CPS1 Synth address space',async()=>{
  const {scanOkiInstruments,activeOkiBank}=await import('./oki6295_instruments.js');
  const {Oki6295AudioEngine}=await import('../js/okim6295audioengine.js');
  const scan=scanOkiInstruments(bankedSong());while(!scan.step()){}
  for(const hit of scan.items){
    const bank=activeOkiBank(hit);
    assert.equal(bank.length,0x40000);
    const chip=new Oki6295AudioEngine({clock:1000000});chip.loadOki6295Rom(bank);
    assert.deepEqual(chip.sampleRange(0),{start:1024,stop:2047});
    assert.deepEqual(bank.subarray(1024,2048),hit.bytes());
    assert.equal(bank[2048],255);
  }
});

test('active-bank ROM flattens independent NMK112 sample-table pages and data windows',async()=>{
  const {activeOkiBank}=await import('./oki6295_instruments.js');
  const {Oki6295AudioEngine}=await import('../js/okim6295audioengine.js');
  const chip=new Oki6295AudioEngine({clock:1000000});
  chip.rom=new Uint8Array(0x40000);
  for(let i=0;i<chip.rom.length;i++)chip.rom[i]=(i>>>16)*16+((i>>>8)&15);
  chip.nmkMode=0x80;chip.nmkBanks.set([3,2,1,0]);
  const bank=activeOkiBank(chip);
  for(const [address,value] of [[0,48],[0x100,33],[0x200,18],[0x300,3],[0x400,52],[0x10000,32],[0x20000,16],[0x30000,0]])
    assert.equal(bank[address],value);
});
