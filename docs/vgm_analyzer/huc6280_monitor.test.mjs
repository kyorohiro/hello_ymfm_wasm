// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHuc6280Cursor} from './huc6280_monitor.js';

test('PCM stream writes stop at the display cursor, restore CH select, and replay on rewind',()=>{
  const header=readFileSync(new URL('../../test/fixtures/huc6280-tone.vgm',import.meta.url)).subarray(0,256);
  const commands=[0xb9,0,2,0xb9,4,0xdf,0xb9,0,0,
    0x67,0x66,5,4,0,0,0,1,2,3,4,
    0x90,0,0x1b,2,6,0x91,0,5,1,0,0x92,0,0x11,0x2b,0,0,
    0x93,0,0,0,0,0,1,4,0,0,0,0x61,25,0,0xb9,6,17,0x66];
  const bytes=Buffer.concat([header,Buffer.from(commands)]);
  bytes.writeUInt32LE(bytes.length-4,4);
  const cursor=createHuc6280Cursor(bytes);
  for(const [time,expected] of [[0,[]],[8,[1,2,3]],[25,[1,2,3,4]],[4,[1,2]]]){
    const state=cursor.read(time);
    assert.equal(state.selectedChannel,0);
    assert.deepEqual(cursor.history[2],expected);
    assert.equal(state.waveforms[0][0],time===25?17:0);
  }
});
