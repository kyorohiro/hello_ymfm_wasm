// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createYm2612} from '../js/ym2612.js';
import factory from '../generated/ym2612_wasm.js';
import {parseSong} from './driver.js';
import {fmProbe} from './demo.js';
import {advance,startClock} from './clock.js';
import {renderFrame} from './audio.js';
import {sampleId,decodeDPCM,initDAC,renderDAC,triggerDAC} from './dac.js';

function fixture() {
  const song=parseSong(Uint8Array.of(0,0,1,0,1,128,10,0,0,0,0x81,1,1,0x80,2,0xf2));
  song.dac=new Map([[0x81,{delay:1,pcm:Uint8Array.from({length:2000},(_,i)=>i%80<40?160:96)}]]);
  return song;
}

test('filter prototype files and other titles before taking the sample ID',()=>{
  assert.equal(sampleId('Sonic The Hedgehog 2/DAC/DAC_83.bin'),131);
  for(const path of ['Music_07xx_Wai/DAC/DAC_83.bin','DAC/DAC_86_proto.bin',
    'smps-rips-master/Z80/Other/DAC/DAC_81.bin','DAC_88.bin'])
    assert.equal(sampleId(path),null);
});
test('DPCM uses high nibble first and wraps at eight bits',()=>{
  const deltas=new Uint8Array(16);
  deltas[1]=127; deltas[2]=2; deltas[3]=253;
  assert.deepEqual([...decodeDPCM([0x12,0x30],deltas)],[255,1,254,254]);
});
test('FM6 excludes DAC entirely',()=>{
  const song=fixture();
  song.tracks.push({label:'FM6'});
  const writes=[];
  assert.equal(startClock(song,(...args)=>writes.push(args)).dac,null);
  assert.deepEqual(writes.slice(-7),[[0x2b,0,0],...[0,1,2,4,5,6].map(code=>[0x28,code,0])]);
  assert.ok(!writes.some(([r])=>r===0x2a));
});
test('duration repeats the sample, rest leaves the current hit alone',()=>{
  const clock=startClock(fixture(),()=>{});
  advance(clock);
  clock.dac.index=9;
  advance(clock); advance(clock);
  assert.equal(clock.dac.index,0);
  clock.dac.index=11;
  advance(clock); advance(clock);
  assert.equal(clock.dac.index,11);
  assert.equal(clock.dac.active,true);
  assert.throws(()=>triggerDAC(clock.dac,0x92),/Unknown/);
});
test('DAC pacing is independent of buffer boundaries',()=>{
  function run(sizes,delay) {
    const writes=[];
    const d=initDAC(fixture(),(r,v)=>{if(r===0x2a) writes.push(v);});
    triggerDAC(d,129);
    d.sample.delay=delay;
    const chip={generateStereoView:n=>({left:new Float32Array(n),right:new Float32Array(n)})};
    for(const size of sizes) renderDAC(d,chip,size,53267);
    return writes;
  }
  assert.deepEqual(run([20,100,700,68],1),run([888],1));
  assert.ok(run([888],23).length<run([888],1).length);
});
test('isolated drum reaches both YM2612 outputs and finishes',async()=>{
  const chip=await createYm2612(factory,{wasmBinary:await readFile(new URL('../generated/ym2612_wasm.wasm',import.meta.url))});
  try {
    chip.reset();
    const clock=startClock(fixture(),(...args)=>chip.writeRegister(...args));
    const {left,right}=renderFrame(clock,chip);
    for(const pcm of [left,right]) assert.ok(Math.max(...pcm)-Math.min(...pcm)>0.01);
    for(let i=0;i<7;i++) renderFrame(clock,chip);
    assert.equal(clock.dac.active,false);
  } finally { chip.dispose(); }
});

test('uninterrupted DAC writes follow the measured Z80 cycle intervals',()=>{
  for(const [delay,cycles] of [[1,144],[2,157],[23,430],[29,508]]) {
    const times=[];
    let time=0;
    const d=initDAC(fixture(),(reg)=>{ if(reg===0x2a) times.push(time); });
    times.length=0;
    triggerDAC(d,129);
    d.sample.delay=delay;
    const chip={generateStereoView(size) {
      time+=size;
      return {left:new Float32Array(size),right:new Float32Array(size)};
    }};
    // One output frame per CPU cycle. Split exactly at a pending write.
    renderDAC(d,chip,cycles,3579545);
    renderDAC(d,chip,cycles+1,3579545);
    assert.deepEqual(times,[0,cycles,2*cycles]);
  }
});

test('IRQ holds DAC output once and preserves fractional progress across buffers',()=>{
  const d=initDAC(fixture(),()=>{});
  const times=[];
  let time=0;
  d.write=()=>times.push(time);
  const chip={generateStereoView(n) {
    time+=n;
    return {left:new Float32Array(n),right:new Float32Array(n)};
  }};
  triggerDAC(d,129);
  d.pauseCycles=50;
  for(const size of [20,30,40]) renderDAC(d,chip,size,3579545);
  assert.deepEqual(times,[50]);
  d.pauseCycles=100;
  renderDAC(d,chip,204,3579545);
  assert.deepEqual(times,[50]);
  renderDAC(d,chip,1,3579545);
  assert.deepEqual(times,[50,294]);
});

test('clock schedules a new onset on retrigger and a shorter stall on idle updates',()=>{
  const clock=startClock(fixture(),()=>{});
  advance(clock);
  const onset=clock.dac.pauseCycles;
  assert.ok(onset>0);
  advance(clock);
  assert.ok(clock.dac.pauseCycles>0 && clock.dac.pauseCycles<onset);
  advance(clock);
  assert.equal(clock.dac.pauseCycles,onset);
  assert.equal(clock.dac.fmWrites,0);
});

test('DAC startup silences FM6 before routing and enabling the converter',()=>{
  const writes=[];
  startClock(fixture(),(...args)=>writes.push(args),v=>writes.push(v));
  assert.deepEqual(writes.slice(0,6),[2,6,1,5,0,4].map(code=>[0x28,code,0]));
  assert.deepEqual(writes.slice(6,198),Array.from({length:192},(_,i)=>[0x30+(i>>1),255,i&1]));
  assert.deepEqual(writes.slice(198),[
    0x9f,0xbf,0xdf,0xff,[0x28,6,0],[0x42,255,1],[0x46,255,1],[0x4a,255,1],[0x4e,255,1],
    [0xb6,192,1],[0x2a,128,0],[0x2b,128,0],
    ...[0,1,2,4,5,0].map(code=>[0x28,code,0]),0x1f,0x1f,0x1f
  ]);
});

test('PSG startup uses all three latch codes when all tracks are present',()=>{
  const song=fixture(),bytes=[];
  for(let i=1;i<=3;i++) song.tracks.push({label:'PSG'+i,pc:10});
  startClock(song,null,v=>bytes.push(v));
  assert.deepEqual(bytes,[0x9f,0xbf,0xdf,0xff,0x9f,0xbf,0xdf]);
});

test('RESTORE returns the previous DAC mode once without cancelling the $2A stream',()=>{
  for(const previousDAC of [false,true]) {
    const song=fixture(),modes=[];
    song.bytes[12]=0xe4;
    const c=startClock(song,(reg,v)=>{ if(reg===0x2b) modes.push(v); },null,{previousDAC});
    advance(c);
    assert.equal(c.dac.active,true);
    advance(c); advance(c); advance(c);
    assert.ok(c.restore && c.ended);
    assert.equal(c.dac.active,true);
    assert.deepEqual(modes,[128,previousDAC?128:0]);
  }
});

test('ordinary END leaves DAC mode unchanged',()=>{
  const modes=[];
  const c=startClock(fixture(),(reg,v)=>{ if(reg===0x2b) modes.push(v); });
  for(let i=0;i<12;i++) advance(c);
  assert.equal(c.ended,true);
  assert.deepEqual(modes,[128]);
});

test('a busy fade can span two video frames with only one music update',()=>{
  const chip={sampleRate:()=>48000,generateStereoView(n) {
    return {left:new Float32Array(n),right:new Float32Array(n)};
  }};
  for(const loads of [1,7]) {
    const events=Array.from({length:loads},()=>[0xef,0]).flat();
    const song=parseSong(fmProbe([...events,0xa5,96,0xf2]));
    song.dac=fixture().dac;
    const clock=startClock(song,()=>{});
    triggerDAC(clock.dac,129);
    clock.fadeFrames=121;
    const out=renderFrame(clock,chip);
    assert.equal(out.left.length,loads===1?800:1600);
    assert.equal(clock.frame,1);
    assert.equal(clock.fadeFrames,120);
    assert.ok(clock.dac.index>0);
    assert.equal(renderFrame(clock,chip).left.length,800);
  }
});

test('the playback mixer scales YM2612 and PSG separately without changing track time',()=>{
  const clock=startClock(fixture());
  const stereo=(left,right)=>({generateStereoView:n=>({
    left:new Float32Array(n).fill(left),right:new Float32Array(n).fill(right)
  })});
  const chip={...stereo(0.5,-0.25),sampleRate:()=>48000},psg=stereo(0.25,0.5);
  for(const [fm,level,left,right] of [[1,0,0.5,-0.25],[0,1,0.25,0.5],[0.5,0.25,0.3125,0]]) {
    const out=renderFrame(clock,chip,psg,{fm,psg:level});
    assert.ok(out.left.every(v=>v===left));
    assert.ok(out.right.every(v=>v===right));
  }
  assert.equal(clock.frame,3);
});
