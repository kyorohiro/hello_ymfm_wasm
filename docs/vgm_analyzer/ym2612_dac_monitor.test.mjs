import test from 'node:test';
import assert from 'node:assert/strict';
import {createYm2612DacCursor} from './ym2612_dac_monitor.js';

test('CH6 tracks each chip, compact bank writes, timed stream writes and held DAC levels across seeks',()=>{
  const commands = [0x67,0x66,0,2,0,0,0,192,64,0x70,
    0x52,0x2b,128,0x82,0xa2,0x2a,255,0xa2,0x2b,128,
    0x90,0,2,0,0x2a,0x91,0,0,1,0,0x92,0,0x44,0xac,0,0,0x95,0,0,0,0,
    0x71,0x52,0x2b,0,0x61,0x50,0x12,0x66];
  const bytes = new Uint8Array(256+commands.length), view = new DataView(bytes.buffer);
  bytes.set([86,103,109,32]); view.setUint32(8,0x171,true);
  view.setUint32(0x34,0xcc,true); view.setUint32(0x2c,0x40000000+7670454,true); bytes.set(commands,256);
  const first = createYm2612DacCursor(bytes,0,true), second = createYm2612DacCursor(bytes,1,true);
  assert.equal(first.read(0).enabled,false);
  const wave = first.read(5);
  assert.deepEqual([...wave.ring.slice(0,5)],[0,.5,.5,.5,-.5]);
  assert.equal(wave.enabled,false);
  assert.equal(second.read(5).ring[4],127/128);
  assert(first.read(4500).ring.every(x=>x===0));
  assert.equal(first.read(2).enabled,true);
  assert.equal(first.read(2).ring[1],.5);
});
