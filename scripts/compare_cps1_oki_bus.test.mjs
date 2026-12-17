// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {compareOkiBus} from './compare_cps1_oki_bus.mjs';
import {scoreWrites} from './compare_cps1_sequence.mjs';
import {okiStopByte} from '../docs/synth-cps1/sequencer/oki-audition.js';

const rom=new Uint8Array(0x40000);
rom.set([0,4,0,0,5,255],8);
rom.set([0,8,0,0,8,63],88);
const write=value=>({port:'oki',access:'W',value,sample:0});
const status=(mask,sample=0)=>({port:'oki',access:'R',value:240|mask,sample});
const trace=(...events)=>({timebaseHz:44100,bus:events.map((e,id)=>({id,...e}))});

test('V4.25 INSTR selects the phrase independently of NOTE and explicit audition slot',()=>{
  for(let voice=1;voice<=4;voice++){
    for(const instrument of [0,1]){
      const {writes}=scoreWrites('TRACK OKI1\nINSTR '+instrument+'\nNOTE 14, 1\nNOTE 1, 1\nEND',
        {voice,ticks:4,attenuation:3,sampleBank:rom});
      const [select,start]=writes.map(w=>w.value);
      assert.deepEqual(writes.map(w=>w.value),[select,start,select,start]);
      const bit=1<<(voice-1);
      assert.deepEqual([select,start],[instrument?0x8b:0x81,bit*16+3]);
      const bus=trace(write(select),status(0),write(start),status(bit),status(instrument?0:bit,1600),
        {...write(okiStopByte(voice)),sample:1600},status(0,1600));
      assert.equal(compareOkiBus(bus,rom,1).mismatches,0);
    }
  }
});

test('first disagreement identifies the request and status event without reallocating a busy voice',()=>{
  const bus=trace(write(129),write(17),write(139),write(18),status(2),status(0));
  const report=compareOkiBus(bus,rom,1);
  assert.equal(report.busyRequests,1);
  assert.equal(report.mismatches,2);
  assert.equal(report.firstMismatch.id,4);
  assert.equal(report.firstMismatch.actual,1);
  assert.equal(report.firstMismatch.lastCommand.phrase,11);
  assert.equal(report.firstMismatch.lastCommand.attenuation,2);
});

test('reject absent clock context, sliced captures or missing status observations',()=>{
  assert.throws(()=>compareOkiBus(trace(write(129)),rom),/initial pin/);
  assert.throws(()=>compareOkiBus(trace(write(129)),rom,0),/No OKI status/);
  assert.throws(()=>compareOkiBus(trace({...status(0),id:1}),rom,0),/full/);
});
