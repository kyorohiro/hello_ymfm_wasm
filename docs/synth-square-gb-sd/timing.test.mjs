// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {previewCommands,pulsePreview,tempoMarkers,pulseFragment,markerCalls,lengthUnits,readTable,createPulseUpdates} from './timing.js';

test('E7 boundary predictions retain half units',()=>{
  assert.deepEqual(markerCalls(128,[12,12,12,12]),[1,3,7,9,13]);
  assert.deepEqual(markerCalls(128,Array.from({length:13},(_,i)=>i)),
    [1,97,169,217,249,285,309,325,343,355,363,369,373,375]);
  assert.throws(()=>markerCalls(0,[0]));
  assert.throws(()=>lengthUnits(13));
});
test('independent cursors and trigger high byte on negative pitch carry',()=>{
  const next=createPulseUpdates({period:0x706,
    volume:{bytes:Uint8Array.of(1,242,1,146,0,0,81),address:0x5100},
    vibrato:{bytes:Uint8Array.of(3,128,1,127,0,0,82),address:0x5200}});
  const calls=Array.from({length:15},next);
  assert.deepEqual(calls[2],[[8,134],[9,6],[7,242],[9,135]]);
  assert.deepEqual(calls[5],[[7,146],[9,135]]);
  assert.deepEqual(calls[8],[[7,242],[9,135]]);
  assert.deepEqual(calls[11],[[8,133],[9,7],[7,146],[9,135]]);
  assert.deepEqual(calls[14],calls[2]);
  assert.equal(calls.flat().length,16);
});
test('reject malformed or unverified table operations',()=>{
  for(const bytes of [[],[1],[0,0],[0,255,80],[0,0,81],[0,3,81]]){
    assert.throws(readTable(Uint8Array.from(bytes),0x5100,'volume'));
  }
  const t={bytes:Uint8Array.of(2,255),address:0};
  assert.throws(()=>createPulseUpdates({period:-1,volume:t,vibrato:t}),/Invalid Pulse/);
});

test('signed E4 wraps at 11 bits, recovers and retains the base retrigger byte',()=>{
  for(const [period,raw,wrapped] of [[44,211,2047],[44,128,1964],[2032,16,0],[2032,127,111]]){
    const next=createPulseUpdates({period,
      volume:{bytes:Uint8Array.of(255,240),address:0x5100},
      vibrato:{bytes:Uint8Array.of(1,raw,1,0,1,raw),address:0x5200}});
    const calls=Array.from({length:9},next);
    const pitch=[[8,wrapped&255],[9,wrapped>>8]];
    assert.deepEqual(calls[2],[...pitch,[7,240],[9,128|(period>>8)]]);
    assert.deepEqual(calls[5],[[8,period&255],[9,period>>8]]);
    assert.deepEqual(calls[8],pitch);
  }
});

const settings={period:0x706,volume:{address:0x5100,bytes:Uint8Array.of(2,242,1,146,4,82,0,0,81)},
  vibrato:{address:0x5200,bytes:Uint8Array.of(1,1,3,2,2,3,0,0,82)}};
test('note resets both tables before a coincident update, E continues and F suspends',()=>{
  const middle=op=>pulseFragment(128,[0x90,op,0x80],settings)[1];
  const note=middle(0x90),hold=middle(0x9e),rest=middle(0x9f);
  assert.deepEqual(note.writes,[[7,242],[8,6],[9,135]]);
  assert.deepEqual(note.updates[0],{call:9,writes:[[8,7],[9,7],[7,242],[9,135]]});
  assert.deepEqual(hold.writes,[]);
  assert.deepEqual(hold.updates[0],{call:9,writes:[[7,146],[9,135]]});
  assert.deepEqual(rest,{start:9,end:17,writes:[[8,255],[9,7]],updates:[]});
  const after=pulseFragment(128,[0x90,0x9f,0x9e],settings)[2];
  assert.deepEqual(after.updates[0],{call:18,writes:hold.updates[0].writes});
});
test('odd lengths defer updates but leave the attack on the early boundary',()=>{
  const second=pulseFragment(24,[0xc0,0x80],settings)[1];
  assert.equal(second.start,10);
  assert.equal(second.updates[0].call,21);
  for(const bad of [[],[0x9f],[0x0e],[0xd0]])assert.throws(()=>pulseFragment(128,bad,settings));
});

test('E7 changes preserve fractional phase and a zero stops new markers',()=>{
  assert.deepEqual(tempoMarkers([100,32,100],[12,12,8]),[1,3,19,35]);
  assert.deepEqual(tempoMarkers([128,0,128],[9,8,9]),[1,9]);
  assert.deepEqual(tempoMarkers([0],[9]),[1]);
  assert.throws(()=>tempoMarkers([256],[8]));
  assert.throws(()=>tempoMarkers([100],[]));
});

test('E4 prediction distinguishes a short note, delay, loop and a fresh attack',()=>{
  const settings={volume:{address:0x5100,bytes:Uint8Array.of(255,130)},
    vibrato:{address:0x5200,bytes:Uint8Array.of(1,0,1,8,1,248,0,2,82)}};
  const read=(tempo,...notes)=>pulsePreview(tempo,notes,settings).summary;
  assert.deepEqual(read(128,0xc0,0x80),{end:3,onset:null,loop:null,min:null,max:null});
  assert.deepEqual(read(128,0xb0),{end:5,onset:null,loop:null,min:0,max:0});
  assert.deepEqual(read(128,0x90,0x9f,0x9e),{end:9,onset:6,loop:null,min:0,max:8});
  assert.deepEqual(read(128,0x90,0x9e),{end:17,onset:6,loop:6,min:-8,max:8});
  assert.deepEqual(read(64,0x90),read(128,0x90,0x9e));
  settings.vibrato.bytes.fill(0,3,4);
  assert.equal(read(128,0x80).loop,6);
});

test('E7 during a hold preserves E4 countdown and absolute update phase',()=>{
  const settings={volume:{address:0x5100,bytes:Uint8Array.of(255,130)},
    vibrato:{address:0x5200,bytes:Uint8Array.of(1,1,2,254,3,3,0,0,82)}};
  function play(...bytes){
    const {notes,tempos}=previewCommands(128,bytes);
    return pulsePreview(tempos,notes,settings);
  }
  const {events,summary}=play(0x90,0xe7,64,0x9e,0xe7,128,0x8e);
  assert.deepEqual(events.map(e=>e.start),[1,9,25]);
  assert.deepEqual(events.flatMap(e=>e.updates.map(u=>u.call)),[3,6,12,21,24,30]);
  assert.deepEqual(summary,{end:37,onset:3,loop:18,min:-2,max:3});
  const frozen=play(0xc0,0xe7,0,0x9e,0xe7,128,0x8e);
  assert.equal(frozen.events.length,2);
  assert.equal(frozen.events[1].stall,'waiting');
  assert.equal(frozen.summary.onset,null);
  assert.equal(play(0x90,0xe7,0,0x9e).summary.loop,18);
  assert.equal(play(0xc0,0xe7,32,0x9e).summary.onset,12);
});
test('CH2 preview validates inline tempo bytes and counts only track events',()=>{
  const read=(...bytes)=>previewCommands(128,bytes);
  for(const bytes of [[144,231],[144,231,0],[231,64,144],[144,231,64,231,32,144]])
    assert.throws(()=>read(...bytes),/E7/);
  assert.throws(()=>read(...Array(9).fill(144)),/8 notes/);
  assert.deepEqual(read(144,231,255,158,158).tempos,[128,255,255]);
});
