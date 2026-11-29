// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createMsm5205Cursor} from './msm5205_monitor.js';

test('MSM5205 trace follows clocked decodes, external edges and backwards seek',()=>{
  const commands=[0x32,1,0x32,0,0x32,0x10,0x32,0x17,0x61,2,0,
    0x32,0x43,0x32,0x50,0x32,0x13,0x61,3,0,0x32,0x21,0x32,0x21,0x61,1,0,0x32,1,0x66];
  const bytes=new Uint8Array(256+commands.length), view=new DataView(bytes.buffer);
  bytes.set([86,103,109,32]);view.setUint32(8,0x172,true);view.setUint32(0x34,204,true);
  view.setUint32(0xf0,44100*96,true);bytes[0xd7]=4;bytes.set(commands,256);
  const cursor=createMsm5205Cursor(bytes);
  for(const t of [0,1,2,4,5,6,1]){
    assert(cursor.seek(t));
    const chip=cursor.chip;
    assert.equal(chip.bits,t<2?4:3);
    assert.equal(chip.fifo.length,t===0?2:t<5?1:0);
    assert.deepEqual(chip.history.slice(0,2),[2,31].slice(0,t));
    assert.equal(chip.history.length,Math.min(2,t)+(t>=5?1:0));
    assert.equal(chip.resetLine,t===6?1:0);
  }
});
