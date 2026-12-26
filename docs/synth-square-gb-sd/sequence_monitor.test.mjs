// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {sequenceFrames} from './sequence_monitor.js';
import {traceFlow} from './flow.js';

test('keep track state across empty PLAYs, distinguish repeated writes from changes',()=>{
  const track={channel:2,...traceFlow(Uint8Array.of(0x90,0x9e,0x9f,255),0x5000)};
  const calls=Array.from({length:track.rows.at(-1).call+1},()=>[]);
  calls[0]=[[6,128],[21,255]];
  calls[1]=[[7,242],[8,3],[9,134]];
  calls[3]=[[7,242],[8,4],[9,134]];
  const frames=sequenceFrames([track],calls);
  const [note,hold,rest,end]=track.rows.map(r=>frames[r.call].states[1]);
  assert.deepEqual([hold,rest,end],['Hold '+note,'Rest','End']);
  assert.equal(frames[2].values[6],128);
  assert.equal(frames[2].values[8],3);
  assert.equal(frames[2].touched.size,0);
  assert.deepEqual([...frames[3].changed],[8]);
  assert.deepEqual([...frames[3].touched],[7,8,9]);
  assert(frames[3].triggers.has(9));
  assert(!frames[4].triggers.size);
});

test('Wave trigger survives later writes in the same PLAY and the Wave bytes persist',()=>{
  const calls=[[],[[32,17],[14,135],[14,7]],[],[[32,18],[32,17]]];
  const frames=sequenceFrames([],calls);
  assert(frames[1].triggers.has(14));
  assert.equal(frames[1].values[14],7);
  assert.equal(frames[2].values[32],17);
  assert(frames[3].changed.has(32));
  assert.equal(frames[3].values[32],17);
});

import {prepareSequence} from './sequence_vgm.js';

const track=(channel,...ops)=>({channel,...traceFlow(Uint8Array.from(ops),0x5000,channel)});
function monitored(tracks){
  const settings={
    volume:{address:0x5100,bytes:Uint8Array.of(5,240,1,160,0,0,81,1,80,2,64,0,7,81)},
    vibrato:{address:0x5200,bytes:Uint8Array.of(5,255,1,2,0,0,82,1,255,2,20,0,7,82)},
    wave:{address:0x5500,bytes:new Uint8Array(16)}
  };
  const reads=[];
  const calls=prepareSequence(tracks,settings,reads);
  assert.deepEqual(calls,prepareSequence(tracks,settings));
  return {reads,frames:sequenceFrames(tracks,calls,reads)};
}

test('E0 follows actual fetches, including attack, held countdown and jump destination',()=>{
  const ops=[144,224,7,81,158,158,144,255];
  const {reads,frames}=monitored([track(1,...ops),track(2,...ops)]);
  assert.deepEqual(frames[1].tables.volume2,
    {call:1,channel:2,kind:'volume',address:0x5100,attack:true,duration:5,value:240});
  assert.equal(frames[9].tables.volume2.call,3);
  assert.equal(frames[16].tables.volume1.address,0x5102);
  assert.equal(frames[18].tables.volume2.address,0x5107);
  assert.equal(frames[19].tables.volume1.address,0x5100);
  assert.equal(frames[25].tables.volume1.address,0x5107);
  assert.deepEqual(reads.filter(r=>r.channel===1&&r.kind==='volume'&&r.call===1).map(r=>r.attack),[true,false]);
});

test('E4 redirects to identical signed values only on lookup, with independent Wave phase',()=>{
  const {frames}=monitored([track(2,144,228,7,82,158,142,144,255),
    track(3,232,0,85,224,64,228,7,82,128,255)]);
  assert.equal(frames[1].tables.vibrato3,undefined);
  assert.equal(frames[2].tables.vibrato3.address,0x5207);
  assert.equal(frames[2].tables.volume3,undefined);
  assert.equal(frames[17].tables.vibrato2.address,0x5200);
  assert.equal(frames[17].tables.vibrato2.value,-1);
  assert.equal(frames[18].tables.vibrato2.address,0x5207);
  assert.equal(frames[18].tables.vibrato2.value,-1);
  assert.equal(frames[18].tables.vibrato2.duration,1);
});
