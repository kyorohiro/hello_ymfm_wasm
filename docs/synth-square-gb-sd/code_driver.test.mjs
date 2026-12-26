// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {codeDriver} from './code_driver.js';
import {pulsePeriod} from './timing.js';

const tables={volume:'01 F2 01 92 00 00 51',vibrato:'01 FF 01 01 00 00 52',
  wave:'00 11 22 33 44 55 66 77 88 99 AA BB CC DD EE FF'};

test('three Code instruments share an APU and keep their own table phases',()=>{
  const writes=[];
  const d=codeDriver((...w)=>writes.push(w),()=>tables);
  for(const ch of [0,1,2])d.client.instrument(ch).noteOn(60);
  assert.equal(d.playing,true);
  const p=pulsePeriod(2,0);
  for(const delta of [-1,1]){
    for(const reg of [3,13,8]){
      writes.length=0;
      d.step();
      assert.deepEqual(writes.filter(([r])=>[3,8,13].includes(r)),[[reg,(p+delta)&255]]);
    }
  }
  writes.length=0;
  d.stop();d.step();d.stop();
  assert.equal(d.playing,false);
  assert.deepEqual(writes,[[2,0],[7,0],[12,0]]);
});

test('a replaced handle cannot silence a newer note on the same channel',()=>{
  const writes=[],draft={...tables};
  const d=codeDriver((...w)=>writes.push(w),name=>{assert.equal(name,'A');return draft;});
  const older=d.client.instrument(1,{set:'A'});
  draft.volume='01 92';
  const newer=d.client.instrument(1,{set:'A'});
  older.noteOn(60);
  newer.noteOn(61);
  older.noteOff();
  assert.deepEqual(writes.filter(([r])=>r===7),[[7,242],[7,146]]);
  assert.equal(d.resolveNoteTarget(older,'noteOff'),null);
  const {target,channel}=d.resolveNoteTarget(newer,'noteOff');
  target.noteOff(channel);
  assert.deepEqual(writes.at(-1),[7,0]);
  assert.equal(d.playing,false);
});

test('unsupported channels, keys and missing waves fail before APU writes',()=>{
  const writes=[];
  const d=codeDriver((...w)=>writes.push(w),()=>tables);
  assert.throws(()=>d.client.instrument(3),/CH1/);
  assert.throws(()=>d.client.instrument(2,{wave:1}),/outside bank/);
  assert.throws(()=>d.client.instrument(0).noteOn(121),/MIDI/);
  assert.deepEqual(writes,[]);
});
