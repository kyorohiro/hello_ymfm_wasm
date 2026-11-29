// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createWonderSwanVoiceCursor} from './wonderswan_monitor.js';

test('cursor restores wave RAM, sweep, noise and streamed CH2 DAC writes at a partial wait',()=>{
  const header=readFileSync(new URL('../../test/fixtures/wonderswan-tone.vgm',import.meta.url)).subarray(0,256);
  const commands=[0xbc,15,1,0xc6,0,64,0xa1,0xbc,12,0xff,0xbc,13,0,0xbc,14,0x15,
    0xbc,16,0xef,0xbc,20,9,0x67,0x66,0,4,0,0,0,128,255,0,64,
    0x90,0,0x21,0,9,0x91,0,0,1,0,0x92,0,0x11,0x2b,0,0,
    0x93,0,0,0,0,0,1,4,0,0,0,0x61,20,0,0xbc,16,15,0x66];
  const bytes=Buffer.concat([header,Buffer.from(commands)]);
  bytes.writeUInt32LE(bytes.length-4,4);
  const cursor=createWonderSwanVoiceCursor(bytes);
  for (const [time,expected] of [[8,[128,255,0]],[4,[128,255]]]) {
    const voices=cursor.read(time);
    assert.deepEqual(voices.map(v=>v.mode),['Wave','Voice PCM','Sweep','Noise']);
    assert.deepEqual(voices[0].samples.slice(0,2),[1,10]);
    assert.deepEqual(voices[1].samples,expected);
    assert.equal(voices[1].balance,'1× / ½×');
    assert.equal(voices[2].detail,'-1 / 2.7 ms');
    assert.equal(voices[3].detail,'Type 5 · Running');
  }
  assert(cursor.read(20).every(v=>v.mode==='Wave'));
});
