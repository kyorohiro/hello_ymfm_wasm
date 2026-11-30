import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createDmgLengthCounter,createDmgLengthCursor} from './gameboy_length.js';
import {dmgLengthFixture} from '../../test/helpers/dmg_length_fixture.mjs';
import {GameboyApu} from '../js/gameboyapu.js';
import factory from '../generated/gameboy_apu_wasm.js';

test('expiry matches CH1 PCM cut-off with sustained CH2; seek restores ticks and reload',async()=>{
  const {buffer,clock,setup}=dmgLengthFixture(),cursor=createDmgLengthCursor(buffer);
  const chip=await GameboyApu.create({clock,moduleFactory:factory,moduleOptions:{wasmBinary:readFileSync(new URL('../generated/gameboy_apu_wasm.wasm',import.meta.url))}});
  try{
    for(const [r,v] of setup)chip.writeRegister(r,v);
    const {left,right}=chip.generateStereo(16000),last=right.findLastIndex(v=>v!==0);
    assert.equal(cursor.read(last-1)[0],1);
    assert.equal(cursor.read(last+1)[0],0);
    assert(new Set(left.slice(last+1)).size>1);
    assert.deepEqual(cursor.read(4410),[38,null,null,null]);
    assert.deepEqual(cursor.read(44100),[32,null,null,null]);
    assert.equal(cursor.read(0)[0],63);
  }finally{chip.dispose();}
});
test('disabled counters freeze, CH3 uses 256 steps and retrigger preserves the core counter',()=>{
  for(const mask of [63,255]){
    const c=createDmgLengthCounter(mask);
    c.load(0);c.control(192,false);assert.equal(c.remaining,mask+1);
    c.tick(12);c.control(0,false);c.tick(50);assert.equal(c.remaining,null);
    c.control(64,true);assert.equal(c.remaining,mask-12);
    c.tick(mask-12);assert.equal(c.remaining,0);
    c.tick(4);c.control(192,true);assert.equal(c.remaining,mask-3);
    c.powerOff();assert.equal(c.remaining,null);
  }
});
test('length writes while powered off are retained; dual DMG counters are independent',()=>{
  const {buffer,clock}=dmgLengthFixture(),h=buffer.subarray(0,256);
  h.writeUInt32LE(clock+0x40000000,0x80);
  const bytes=Buffer.concat([h,Buffer.from([0xb3,0x8b,128,0xb3,0x96,128,0xb3,0x8e,192,0x61,0x3a,0x11,0x66])]);
  assert.deepEqual(createDmgLengthCursor(bytes,0).read(4410),[null,null,null,null]);
  assert.deepEqual(createDmgLengthCursor(bytes,1).read(4410),[null,null,102,null]);
});
