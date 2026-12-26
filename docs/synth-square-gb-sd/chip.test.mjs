// SPDX-License-Identifier: BSD-3-Clause
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialRegisters,auditionWrites} from './chip.js';
import {registerSnapshot,gbsCursor} from './analyzer/gbs_playback.js';

test('solo audition routes and triggers only one channel and preserves captured registers',()=>{
  const v=initialRegisters(),copy=v.slice();
  for(let ch=0;ch<4;ch++){
    const writes=auditionWrites(v,ch,69);
    const read=r=>writes.find(w=>w>>8===r)&255;
    assert.equal(read(21),17<<ch);
    assert.equal(writes.at(-1)>>8,ch*5+4);
    assert.equal(writes.at(-1)&192,128);
    if(ch<3)assert.equal(((writes.at(-1)&7)<<8)|read(ch*5+3),ch===2?1899:1750);
    else assert.equal(read(18),v[18]);
    if(ch===2)assert.deepEqual(writes.filter(w=>w>>8>=32).map(w=>w&255),v.slice(32));
  }
  assert.deepEqual(v,copy);
});

test('last trigger survives a skipped call, DAC off and lookahead but not a rewind',()=>{
  const words=Uint16Array.of(0x1680,0x1477,0x15ff,0x02a2,0x0480,0x0200,0x0261,0x0480);
  const read=gbsCursor({words,offsets:[0,3,5,6,8]});
  const paused=read(2);
  assert.equal(paused.values[2],0);
  assert.equal(read(3).last[0][2],97);
  assert.equal(paused.last[0][2],162);
  assert.equal(read(0).last.length,0);
  const values=[],last=[];
  const first=registerSnapshot(values,words.slice(0,5),0,last);
  registerSnapshot(values,words.slice(5),3,last);
  assert.equal(first.last[0][2],162);
});

test('a later mute in the same PLAY cannot erase the audition copy',()=>{
  const tick=registerSnapshot([],[0x02a2,0x0484,0x0200]);
  assert.equal(tick.values[2],0);
  assert.equal(tick.last[0][2],162);
  assert.equal(tick.last[0][4],132);
});
