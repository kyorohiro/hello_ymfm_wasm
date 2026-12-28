// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSonic1,decode,step,cursor} from './driver.js';
import {reachable} from './instructions.js';
import {advance,startClock} from './clock.js';

import {sonic1Probe} from './demo.js';
import {createYm2612} from '../js/ym2612.js';
import factory from '../generated/ym2612_wasm.js';
import {readFile} from 'node:fs/promises';
import {renderFrame} from './audio.js';

const make=(...ops)=>parseSonic1(Uint8Array.of(0,10+ops.length,1,0,1,6,0,10,0,0,...ops,0));
test('Sonic 1 big-endian header, relative call, return and backward loop',()=>{
  const song=make(0xf8,0,7, 0xf7,0,2,0xff,0xf9, 0xf2, 0xed,0xe3);
  assert.equal(song.voice,21);
  const state=cursor(song.tracks[0]);
  for(const pc of [10,19,20,13,10,19,20,13,18]) assert.equal(step(song,state).pc,pc);
  assert.ok(state.stopped);

});
test('Sonic 1 jump displacement is signed and relative to its low byte',()=>{
  const song=make(0xf6,0xff,0xfe);
  assert.equal(decode(song,10).target,10);
  assert.equal(reachable(song,song.tracks[0],13).size,1);
});
test('Sonic 1 special FM4 stop ends analysis and cannot fall into FM data',()=>{
  const song=make(0xee);
  assert.equal(reachable(song,song.tracks[0],11).size,1);
  const state=cursor(song.tracks[0]);
  step(song,state);
  assert.ok(state.stopped);
  assert.throws(()=>decode(make(0xf8,0),10),/Truncated/);
  assert.throws(()=>reachable(make(0xf6,0,1),song.tracks[0],13),/outside/);
});

test('initial dispatch precedes countdown, EA reloads and zero wraps after 256 updates',()=>{
  const clock=startClock(parseSonic1(sonic1Probe([0xea,2,0x80,10,0xf2],6)));
  for(const [ticks,remaining] of [[1,2],[2,1],[2,2],[3,1],[3,2]]) {
    advance(clock);
    assert.deepEqual([clock.ticks,clock.accumulator],[ticks,remaining]);
  }
  const zero=startClock(parseSonic1(sonic1Probe([0x80,0,0xf2],0)));
  for(let i=0;i<257;i++) advance(zero);
  assert.equal(zero.ticks,256);
  assert.equal(zero.tracks[1].wait,1);
  advance(zero);
  assert.ok(zero.ended);
});

test('68000 voice byte order, algorithm 4 carriers and TL before pan',()=>{
  const bytes=sonic1Probe([0xef,0,0xa5,1,0xe6,1,0x80,4,0xf2]);
  bytes[13]=3;
  bytes.set([4,1,2,3,4],bytes[1]);
  const writes=[];
  const clock=startClock(parseSonic1(bytes),(reg,value)=>writes.push([reg,value]));
  writes.length=0;
  advance(clock);
  assert.deepEqual(writes.slice(1,5),[[0x30,1],[0x38,2],[0x34,3],[0x3c,4]]);
  assert.deepEqual(writes.slice(21,26),[[0x40,24],[0x48,50],[0x44,56],[0x4c,67],[0xb4,192]]);
  writes.length=0;
  advance(clock);
  assert.deepEqual(writes.slice(0,2),[[0x48,51],[0x4c,68]]);
});

test('Sonic 1 FM drives the YM2612 WASM output',async()=>{
  const chip=await createYm2612(factory,{wasmBinary:await readFile(new URL('../generated/ym2612_wasm.wasm',import.meta.url))});
  try {
    chip.reset();
    const clock=startClock(parseSonic1(sonic1Probe()),(r,v,p)=>chip.writeRegister(r,v,p));
    const {left,right}=renderFrame(clock,chip);
    for(const out of [left,right]) assert.ok(out.some(v=>Math.abs(v)>0.001));
  } finally {chip.dispose();}
});

import {sonic1PSG,sonic1DAC} from './sonic1_banks.js';
import {initPSG,updatePSG} from './psg.js';
import {triggerDAC,renderDAC} from './dac.js';

test('retail PSG list uses big-endian lengths and holds the last level',()=>{
  const bytes=Uint8Array.of(76,83,84,95,69,78,86,9,...Array(9).fill([0,3,1,4,128]).flat());
  const bank=sonic1PSG(bytes);
  assert.throws(()=>sonic1PSG(bytes.slice(0,-1)),/Invalid/);
  const writes=[];
  const t={label:'PSG1',event:129,transpose:0,envelope:1,volume:2};
  t.psg=initPSG(t,bank,v=>writes.push(v));
  updatePSG(t,true);
  updatePSG(t,false);
  updatePSG(t,false);
  assert.deepEqual(writes,[134,53,147,150]);
  t.psg.transpose=-1;
  updatePSG(t,true);
  assert.equal(writes.at(-1),159);
  assert.equal(t.psg.skipped,1);
});

test('retail DAC clock and persistent timpani speed stay local to the player',()=>{
  const bank=sonic1DAC([850,1904,4118].map(n=>new Uint8Array(n).fill(0x19)));
  const d={bank,write:()=>{}};
  triggerDAC(d,130);
  assert.deepEqual([...d.sample.pcm.slice(0,2)],[129,128]);
  const out=new Float32Array(441);
  renderDAC(d,{generateStereoView:()=>({left:out,right:out})},441,44100);
  assert.equal(d.index,238);
  triggerDAC(d,136);
  triggerDAC(d,129);
  triggerDAC(d,131);
  assert.equal(d.sample.delay,18);
  assert.equal(bank.get(131).delay,27);
});
