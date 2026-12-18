// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {Oki6295AudioEngine} from '../docs/js/okim6295audioengine.js';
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

test('program bank has no effect on replay while pin 7 bit zero changes the remaining duration',()=>{
  function run(initial,next,bank){
    const pcm=[];
    const bus=trace(write(129),write(16),
      {port:'programBank',access:'W',sample:1600,value:bank},
      {port:'okiPin7',access:'W',sample:2600,value:next},status(0,8000));
    const report=compareOkiBus(bus,rom,initial,block=>pcm.push(...block));
    assert.equal(report.mismatches,0);
    return pcm;
  }
  for(const initial of [0,1]){
    const fixed=run(initial,initial,0);
    assert.deepEqual(run(initial,initial|254,1),fixed);
    const switched=run(initial,1-initial,1);
    assert.deepEqual(switched.slice(0,2600),fixed.slice(0,2600));
    const end=arr=>arr.findLastIndex(x=>x!==0);
    assert.ok(initial ? end(switched)>end(fixed) : end(switched)<end(fixed));
  }
});

test('VGM OKI bank register changes subsequent reads without restarting the sample',()=>{
  const image=new Uint8Array(0x80000);
  image.set(rom);
  image.fill(0x3b,0x400,0x600);
  image.fill(0xb3,0x40400,0x40600);
  function render(data,change){
    const chip=new Oki6295AudioEngine({clock:0x80000000+1000000});
    chip.loadOki6295Rom(data);
    chip.writeOki6295(0,129);
    chip.writeOki6295(0,16);
    const first=chip.processFrames(1320).left;
    const cursor=chip.voices[0].cursor;
    assert.equal(cursor%2,0);
    if(change) chip.writeOki6295(15,1);
    const rest=chip.processFrames(5200).left;
    assert.equal(chip.readStatus()&15,0);
    return {cursor,pcm:[...first,...rest]};
  }
  const switched=render(image,true);
  const composite=image.slice();
  composite.fill(0xb3,0x400+switched.cursor/2,0x600);
  assert.deepEqual(switched,render(composite,false));
  assert.notDeepEqual(switched,render(image,false));
});

test('SF2CE retry can start a finished two-byte phrase but leaves a busy cursor alone',()=>{
  // Representative 1 MHz board timings from the --oki-busy tempo 256 runs.
  // The short gap is 163 us, the longer gap is about 2.3 ms.
  for(const pin of [0,1]) for(const voice of [1,2,3,4]){
    const bit=1<<(voice-1);
    for(const length of [2,32,256,2048]) for(const gap of [7,101]){
      const image=new Uint8Array(0x40000);
      const last=0x1000+length-1;
      image.set([0,16,0,0,last>>8,last&255],8*voice);
      image.fill(0x19,0x1000,last+1);
      const chip=new Oki6295AudioEngine({clock:1000000});
      chip.loadOki6295Rom(image);
      chip.writeOki6295(12,pin);
      const start=()=>{
        chip.writeOki6295(0,128+voice);
        chip.writeOki6295(0,bit<<4);
      };
      start();
      chip.processFrames(gap);
      const idle=length===2 && gap===101;
      assert.equal(chip.readStatus()&15,idle?0:bit);
      const cursor=chip.voices[voice-1].cursor;
      start();
      assert.equal(chip.readStatus()&15,bit);
      assert.equal(chip.voices[voice-1].cursor,idle?0:cursor);
      chip.processFrames(20);
      assert.equal(chip.readStatus()&15,length===2 && !idle && pin?0:bit);
    }
  }
});

test('an OKI target bit never hides differences on other voices',()=>{
  const bus=trace(write(129),write(16),
    {...status(3),targetBit:1}, // V1 agrees, V2 differs
    {...status(0),targetBit:1});
  const result=compareOkiBus(bus,rom,1);
  assert.equal(result.reads,2);
  assert.equal(result.mismatches,2);
  assert.equal(result.targetReads,2);
  assert.equal(result.targetMismatches,1);
  assert.throws(()=>compareOkiBus(trace({...status(0),targetBit:3}),rom,1),/target voice/);
});

test('fixed pin status comparison distinguishes raw MAME time from rounded audio frames',()=>{
  const image=rom.slice();
  image.set([0,4,0,0,4,1],8);
  const timed=(event,us)=>({...event,sample:Math.round(us*44100/1e6),attoseconds:String(BigInt(us)*10n**12n)});
  // Fourth stream tick at 4 / 7575 s. Both reads map to frame 23.
  const bus=trace(timed(write(129),0),timed(write(16),0),timed(status(1),528),timed(status(0),529));
  const run=mode=>compareOkiBus(bus,image,1,undefined,mode);
  assert.equal(run('mame').mismatches,0);
  assert.equal(run('raw').mismatches,1);
  assert.equal(run('integer-frame').mismatches,1);
  assert.equal(run('renderer').mismatches,1);
  assert.throws(()=>run('unknown'),/fixed pin/);
  bus.bus[2].attoseconds='0';
  assert.throws(()=>run('mame'),/Inconsistent/);
  delete bus.bus[2].attoseconds;
  assert.throws(()=>run('mame'),/Missing/);
  assert.throws(()=>compareOkiBus(trace(timed({port:'okiPin7',access:'W',value:0},0)),image,1,undefined,'mame'),/Pin change/);
});
