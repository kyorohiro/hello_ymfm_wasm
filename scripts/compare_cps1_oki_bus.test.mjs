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

test('busy request leaves PCM intact, independent slot adds only the effect, stop replaces it',()=>{
  const bank=rom.slice();
  bank.fill(0x3b,0x400,0x600);
  bank.fill(0xb3,0x800,0x840);
  function render(background,effect,endMask){
    const capture=trace(...background.map(write),
      ...effect.map(value=>({...write(value),sample:800})),status(endMask,2400));
    const pcm=[];
    const report=compareOkiBus(capture,bank,1,block=>pcm.push(...block));
    assert.equal(report.mismatches,0);
    assert.equal(pcm.length,2400);
    return pcm;
  }
  const bg=[0x81,0x10], fx=[0x8b,0x10];
  const base=render(bg,[],1), solo=render([],fx,0);
  assert.ok(base.some(Boolean) && solo.some(Boolean));
  assert.deepEqual(render(bg,fx,1),base);
  assert.deepEqual(render(bg,[0x8b,0x20],1),base.map((v,i)=>v+solo[i]));
  assert.deepEqual(render(bg,[8,...fx],0),base.slice(0,800).concat(solo.slice(800)));
});

test('all attenuation codes scale the same PCM without shortening voice activity',()=>{
  const render=code=>{
    const pcm=[];
    const report=compareOkiBus(trace(write(129),write(16|code),status(1,1024)),rom,1,
      block=>pcm.push(...block));
    assert.equal(report.mismatches,0);
    return pcm;
  };
  const base=render(0);
  assert.ok(base.some(Boolean));
  const gains=[32,22,16,11,8,6,4,3,2,0,0,0,0,0,0,0];
  for(const [code,gain] of gains.entries())
    assert.deepEqual(render(code),base.map(v=>v*gain/32));
});
