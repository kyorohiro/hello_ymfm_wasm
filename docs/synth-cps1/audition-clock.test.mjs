// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {AuditionClock} from './sequencer/audition-clock.js';
import {assembleSongWithLines} from './sequencer/assembler.js';
import {Cps1Score} from './sequencer/score.js';

test('tempo changes preserve fractional ticks from the preceding interval', () => {
  const options = {version:'4.25',base:0x4000};
  const {bytes} = assembleSongWithLines('TRACK FM1\nTEMPO 100\nNOTE 13, 1\nTEMPO 160\nNOTE 14, 1\nEND',options);
  const score = Cps1Score.fromBinary(bytes,options), clock = new AuditionClock();
  const elapsed = [], notes = [];
  let ms = 0;
  while (!score.ended) {
    const frame = score.stepTick();
    elapsed.push(ms);
    if (frame.instructions.some(row=>row.mnemonic === 'NOTE')) notes.push([frame.tick,ms]);
    ms += clock.nextDelay(frame.instructions);
  }
  assert.deepEqual(elapsed,[0,48,96,128,160,176,208]);
  assert.deepEqual(notes,[[0,0],[3,128]]);
});

test('preview handles multiple ticks on an iteration and a zero increment', () => {
  const clock = new AuditionClock();
  const tempo = value => [{mnemonic:'TEMPO',bytes:[5,value>>8,value&255]}];
  assert.equal(clock.nextDelay(tempo(512)),16);
  assert.equal(clock.nextDelay([]),0);
  assert.equal(clock.nextDelay(tempo(0)),Infinity);
});

test('partial ticks latch tempo once and skipped waits preserve fractional clock carry',()=>{
  const a=new AuditionClock(), b=new AuditionClock();
  const tempo=[{mnemonic:'TEMPO',bytes:[5,0,97]}];
  assert.equal(a.frameDelay({tick:0,instructions:tempo,tickComplete:false}),0);
  assert.equal(a.frameDelay({tick:0,instructions:[],tickComplete:true}),b.nextDelay(tempo));
  for(let i=1;i<6;i++)b.nextDelay([]);
  assert.equal(a.frameDelay({tick:6,instructions:[],tickComplete:true}),b.nextDelay([]));
  assert.equal(a.carry,b.carry);
});
