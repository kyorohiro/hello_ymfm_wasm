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
  const cursor=createHuc6280Cursor(bytes,true);
  for(const [time,expected] of [[0,[]],[8,[1,2,3]],[25,[1,2,3,4]],[4,[1,2]]]){
    const state=cursor.read(time);
    assert.equal(state.selectedChannel,0);
    assert.deepEqual(cursor.history[2],expected);
    if(time === 8) {
      assert.deepEqual([...cursor.windows[2].slice(0,8)],Array(4).fill(-15/16).concat(Array(4).fill(-14/16)));
      assert(cursor.windows[0].every(v=>v===0));
    }
    assert.equal(state.waveforms[0][0],time===25?17:0);
  }
});

test('DDA output holds the latch, respects key and noise priority, and survives rewinding',()=>{
  const header=Buffer.from(readFileSync(new URL('../../test/fixtures/huc6280-tone.vgm',import.meta.url)).subarray(0,256));
  const write=(r,v)=>[0xb9,r,v], wait=[0x61,0x88,0x13];
  const commands=[...write(0,4),...write(4,0x5f),...write(6,24),...wait,...write(4,0xdf),...wait,
    ...write(7,128),...wait,...write(6,8),...write(7,0),...wait,...write(4,0x9f),...wait,0x66];
  const bytes=Buffer.concat([header,Buffer.from(commands)]);
  bytes.writeUInt32LE(bytes.length-4,4);
  const cursor=createHuc6280Cursor(bytes,true);
  for(const [position,level] of [[5000,0],[10000,.5],[15000,0],[20000,-.5],[25000,0],[10000,.5]]) {
    cursor.read(position);
    assert(cursor.windows[4].every(v=>v===level));
    assert(cursor.windows[5].every(v=>v===0));
  }
});

test('wave history groups writes per shape and keeps A → B → A between screen refreshes',()=>{
  const header=readFileSync(new URL('../../test/fixtures/huc6280-tone.vgm',import.meta.url)).subarray(0,256);
  const commands=[];
  const write=(r,v)=>commands.push(0xb9,r,v);
  for(const level of [3,7,3]){
    write(4,64);write(4,0);
    for(let i=0;i<32;i++)write(6,level);
    write(4,159);
    commands.push(0x61,100,0);
  }
  const bytes=Buffer.concat([header,Buffer.from([...commands,0x66])]);
  bytes.writeUInt32LE(bytes.length-4,4);
  const cursor=createHuc6280Cursor(bytes);
  cursor.recordStartingAt(0);
  cursor.read(300);
  assert.deepEqual(cursor.changes[0].map(e=>[e.frame,e.wave[0]]),[[0,3],[100,7],[200,3]]);
  assert(cursor.changes[0].every(e=>e.wave.every(v=>v===e.wave[0])));
  cursor.recordStartingAt(Infinity);
  cursor.read(0);
  cursor.read(300);
  assert.equal(cursor.changes[0].length,0);
});
