// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {traceFlow} from './flow.js';
import {assemble} from './sequence_text.js';
import {rollData} from './piano_roll.js';

function track(text,channel=2){
  const lines=new Map(),base=0x5000;
  const bytes=assemble(text,channel,base,lines);
  return {base,lines,channel,...traceFlow(bytes,base,channel)};
}

test('use executed loop iterations and odd PLAY boundaries, not nominal lengths',()=>{
  const t=track('COUNTER 2\nloop: NOTE C#, 3\nREPEAT loop\nEND');
  const {lanes,end}=rollData([t]);
  assert.equal(end,7);
  assert.deepEqual(lanes[0].events.map(e=>[e.start,e.end,e.pitch,e.pc,e.location]),
    [[1,3,73,0x5002,'L2'],[3,7,73,0x5002,'L2']]);
});

test('HOLD keeps pitch through octave changes but does not invent a note after REST',()=>{
  const t=track('NOTE C+, 8\nSHIFT -1\nHOLD 8\nREST 8\nHOLD 8\nNOTE C, 8\nEND');
  assert.deepEqual(rollData([t]).lanes[0].events.map(e=>[e.kind,e.pitch]),
    [['note',84],['hold',84],['rest',null],['hold',null],['note',60]]);
});

test('sort channels and show Wave one octave below Pulse for identical period codes',()=>{
  const text='NOTE C, 12\nEND';
  const {lanes,end}=rollData([track(text),track(text,3),track('NOTE C, 24\nEND',1)]);
  assert.equal(end,25);
  assert.deepEqual(lanes.map(t=>[t.channel,t.events[0].pitch]),[[1,72],[2,72],[3,60]]);
  assert.equal(rollData([track('END')]).end,1);
});
