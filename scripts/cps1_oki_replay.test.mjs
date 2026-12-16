// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createOkiSurveyReader} from './cps1_oki_commands.mjs';
import {createVoiceReplay,voiceTotals} from './cps1_oki_replay.mjs';
import {createKit} from '../docs/synth-cps1/kit.js';

function fixture(){
  const totals=voiceTotals(), read=createOkiSurveyReader();
  const replay=createVoiceReplay(0x80000000+1000000,totals);
  const data=createKit();
  replay({type:'okim6295-rom-data',data,offset:0,memorySize:data.length},0,null);
  function write(sample,...bytes){
    for(const value of bytes){
      const event={type:'okim6295-write',register:0,value,chipIndex:0};
      replay(event,sample,read(event,sample,0));
    }
  }
  return {totals,write};
}

test('a busy slot rejects duplicate, volume change and replacement even with three free slots',()=>{
  const {totals,write}=fixture();
  write(0,0x81,0x12);
  write(16,0x81,0x12);
  write(33,0x81,0x12);
  write(40,0x81,0x13,0x82,0x13);
  const v=totals.voices[0];
  assert.equal(totals.omittedPairs,2);
  assert.equal(totals.comparedFrames,40);
  assert.equal(v.started,1);
  assert.equal(v.repeats,1);
  assert.equal(v.repeatBusy,1);
  assert.equal(v.busySame,2);
  assert.deepEqual(totals.duplicateDelay,{16:1});
  assert.equal(v.busyAttenuationChange,1);
  assert.equal(v.busyOther,1);
  assert.equal(v.busyWithFreeSlot,4);
});

test('stop then replace one slot, preserve a layered voice, allow natural expiry',()=>{
  const {totals,write}=fixture();
  write(0,0x81,0x11,0x81,0x21);
  write(50,8);
  write(66,0x82,0x11);
  write(67,0x82,0x11);
  write(10000,0x82,0x11);
  const [a,b]=totals.voices;
  assert.equal(a.closeStoppedBusy,1);
  assert.equal(a.replacedDifferent,1);
  assert.equal(a.repeatAfterStop,1);
  assert.equal(a.started,3);
  assert.equal(b.startedOverSamePhrase,1);
  assert.equal(b.stops,0);
});

test('one command can target both busy and idle voices',()=>{
  const {totals,write}=fixture();
  write(0,0x80,0x10,0x82,0x31);
  assert.equal(totals.multiVoiceStarts,1);
  assert.equal(totals.voices[0].busyOther,1);
  assert.equal(totals.voices[1].started,1);
  write(1,0x78);
  write(2,0xff,0x10);
  assert.deepEqual(totals.idleRanges,{'1/127/0/0/supplied':1});
  assert.equal(totals.voices[0].empty,1);
  assert.equal(totals.voices[0].closeStops,0);
});

test('allocation separates close replacements, natural expiry and busy duplicates',()=>{
  const {totals,write}=fixture();
  write(0,0x81,0x11);
  write(1,0x81,0x11);
  write(2,8,0x81,0x11);
  write(20000,0x81,0x21);
  write(40000,0x81,0x21);
  const a=totals.allocation;
  assert.equal(a.accepted,4);
  assert.deepEqual(a.byPhrase[1],[2,2,0,0]);
  assert.deepEqual(a.withoutCloseStop[0],[1,2,0,0]);
  assert.equal(a.choices,3);
  assert.equal(a.interruptedWithFreeSlot,1);
  assert.equal(a.repeatedSongPhrases,1);
  assert.equal(a.multipleSlots,1);
  assert.equal(a.repeatedMask,1);
  assert.equal(a.sameMaskDifferentSlot,1);
  assert.equal(a.idleDifferentSlot,1);
  assert.equal(a.examples[0].other.sample,20000);
});

test('only actual choices score the 24 priority orders',()=>{
  const {totals,write}=fixture();
  write(0,0x80,0x81,0x81,0x41,0x82,0x21,0x83,0x11);
  const a=totals.allocation;
  assert.equal(a.choices,3);
  assert.equal(a.forced,1);
  assert.equal(Object.keys(a.priorityMatches).length,24);
  assert.equal(a.priorityMatches['1234'],0);
  assert.equal(a.priorityMatches['4321'],3);
  assert.equal(Object.values(a.priorityMatches).filter(n=>n===3).length,1);
  assert.deepEqual(a.byBusyMask[14],[1,0,0,0]);
});

test('reuse and priority are scored only when the two predictions differ',()=>{
  const {totals,write}=fixture();
  write(0,0x81,0x21);
  write(20000,0x81,0x21);
  write(40000,0x81,0x41);
  write(60000,0x81,0x11);
  write(80000,0x81,0x11);
  const r=totals.reuse;
  assert.equal(r.eligible,4);
  assert.equal(r.reused,2);
  assert.deepEqual(r.windows[706].ascending,{disagree:3,reuse:1,priority:1,neither:1});
  assert.deepEqual(r.windows[706].descending,{disagree:4,reuse:2,priority:0,neither:2});
  assert.equal(r.examples[0].previous.sample,20000);
});

test('reuse excludes busy retries, occupied prior slots, forced targets and close stops',()=>{
  const {totals,write}=fixture();
  write(0,0x81,0x11);
  write(1,0x81,0x11);
  write(2,0x81,0x21);
  write(3,0x10,0x81,0x21);
  write(4,0x10,0x82,0x41,0x82,0x81);
  write(30,0x81,0x21);
  const r=totals.reuse;
  assert.equal(r.repeatPhrase,4);
  assert.equal(r.previousBusy,2);
  assert.equal(r.closeStop,1);
  assert.equal(r.forced,1);
  assert.equal(r.eligible,0);
});

test('an intervening stop on another slot uses the selection timestamp for the exclusion window',()=>{
  const {totals,write}=fixture();
  write(0,0x81,0x21);
  write(20000,8);
  write(20064,0x81);
  write(20070,0x21);
  assert.equal(totals.reuse.windows[16].reused,1);
  assert.equal(totals.reuse.windows[64].eligible,0);
});
