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
