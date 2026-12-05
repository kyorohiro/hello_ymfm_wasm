// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSampleVoice} from './pcm-voice.mjs';
import {SquareOutput,squareFrequency} from './pcm-square.mjs';
import {NoiseOutput} from './pcm-noise.mjs';
import {Mp2kInstrument,reedSource} from './instrument.mjs';

test('FIFO and allocation are independent of host block size', () => {
  function play(block) {
    const chip = new Mp2kInstrument();
    const a = new Int8Array(8192), b = new Int8Array(a.length);
    let position = 0;
    function until(end) {
      while (position < end) {
        const next = Math.min(end,position+block);
        chip.render(a.subarray(position,next),b.subarray(position,next));
        position = next;
      }
    }
    for (let i=0;i<8;i++) chip.noteOn(i,0,60+i);
    until(957);
    chip.noteOn(8,0,72);
    until(1350);
    assert.equal(chip.slots[7].id,8);
    chip.noteOff(7); // Stale key-up must not silence the replacement.
    chip.noteOff(1);
    until(1701);
    assert.equal(chip.slots[7].releasing,false);
    assert.equal(chip.slots[1].releasing,true);
    chip.noteOn(9,0,74,1);
    until(2001);
    assert.equal(chip.slots[1].id,9);
    until(8192);
    assert.ok(a.some(Boolean) && b.some(Boolean));
    return [a,b];
  }
  const expected = play(8192);
  for (const size of [1,127,224,317]) assert.deepEqual(play(size),expected);
});

test('queued and held notes keep their preset while keyboard auditions Files',()=>{
  const chip=new Mp2kInstrument();
  const sample=value=>({samples:Int8Array.of(value,value),loop:true,loopStart:0,rootKey:60,rate:8000});
  const bass=sample(80), kick=sample(-20), selected=sample(10);
  chip.sample=selected;
  chip.trackSamples[0]=bass;
  chip.trackSamples[1]=kick;
  chip.noteOn(1,0,60);
  chip.noteOn(2,1,60);
  chip.trackSamples[0]=kick;
  chip.noteOn(3,0,60);
  chip.noteOn(4,0,60,8,100,true);
  chip.render(new Int8Array(224),new Int8Array(224));
  chip.trackSamples[1]=null;
  chip.noteOn(5,1,61);
  chip.render(new Int8Array(224),new Int8Array(224));
  assert.deepEqual(chip.slots.slice(0,5).map(v=>v.channel.readSample()),[80,-20,-20,10,10]);
});

test('track controls affect all held voices only at the next driver update',()=>{
  const chip=new Mp2kInstrument();
  chip.noteOn(1,1,48);chip.noteOn(2,1,55);chip.noteOn(3,2,60);
  const render=n=>chip.render(new Int8Array(n),new Int8Array(n));
  render(1);
  chip.trackControls[1].pan=0;
  chip.trackControls[1].volume=70;
  render(223);
  const channels=chip.slots.slice(0,3).map(v=>v.channel);
  assert.deepEqual(channels.map(c=>c.pan),[64,64,64]);
  render(224);
  assert.deepEqual(channels.map(c=>c.volume),[70,70,127]);
  assert.deepEqual(channels.map(c=>c.pan),[0,0,64]);
  for(const c of channels.slice(0,2)) {
    assert.equal(c.gains.right,0);assert.ok(c.gains.left>0);
  }
  chip.trackControls[1].volume=0;
  render(224);
  assert.deepEqual(channels[0].gains,{right:0,left:0});
  assert.ok(channels[2].gains.right>0 && channels[2].gains.left>0);
});

test('changing only bend width retunes the held track at the driver boundary',()=>{
  function play(width,bend) {
    const chip=new Mp2kInstrument();
    chip.trackControls[0].bend=32;
    chip.trackControls[1].bend=-32;
    chip.noteOn(1,0,60);
    chip.noteOn(2,1,67);
    const right=new Int8Array(700),left=new Int8Array(700);
    chip.render(right.subarray(0,100),left.subarray(0,100));
    chip.trackControls[0].bendRange=width;
    chip.trackControls[0].bend=bend;
    chip.render(right.subarray(100),left.subarray(100));
    assert.equal(chip.slots[1].bendRange,2);
    return right;
  }
  const changed=play(1,32),unchanged=play(2,32);
  assert.deepEqual(changed,play(2,16));
  assert.deepEqual(changed.slice(0,224),unchanged.slice(0,224));
  assert.notDeepEqual(changed.slice(224),unchanged.slice(224));
});

test('shrinking the voice pool keeps the first four notes and growing starts with idle slots',()=>{
  const chip=new Mp2kInstrument();
  for(let i=0;i<8;i++) chip.noteOn(i,1,55+i);
  chip.render(new Int8Array(224),new Int8Array(224));
  const kept=chip.slots.slice(0,4);
  chip.setVoiceLimit(4);
  assert.deepEqual(chip.slots,kept);
  chip.setVoiceLimit(8);
  assert.deepEqual(chip.slots,[...kept,null,null,null,null]);
  chip.noteOn(8,1,72);
  chip.noteOff(4);
  chip.render(new Int8Array(224),new Int8Array(224));
  assert.equal(chip.slots[4].id,8);
  assert.equal(chip.slots[4].releasing,false);
});

test('switching rate and resizing a full 12-slot pool preserves surviving notes mid-update',()=>{
  const chip=new Mp2kInstrument();
  chip.setFrameLength(304);
  chip.setVoiceLimit(12);
  for (let i=0;i<12;i++) chip.noteOn(i,0,48+i);
  chip.render(new Int8Array(152),new Int8Array(152));
  const kept=chip.slots.slice(0,3);
  assert.ok(chip.slots.every(Boolean));
  chip.setFrameLength(704);
  assert.equal(chip.remaining,352);
  chip.setVoiceLimit(3);
  assert.deepEqual(chip.slots,kept);
  chip.setVoiceLimit(12);
  assert.deepEqual(chip.slots,[...kept,...Array(9).fill(null)]);
  const out=new Int8Array(352);
  chip.render(out,new Int8Array(352));
  assert.ok(out.some(Boolean));
  assert.equal(chip.remaining,0);
});

test('key-off skips rejected attacks and respects input owner and track', () => {
  const chip=new Mp2kInstrument();
  chip.setVoiceLimit(4);
  for (const [id,track,owner] of [[1,0,1],[2,0,2],[3,1,1],[4,0,1]]) {
    chip.noteOn(id,track,62,8,100,false,owner);
  }
  chip.noteOn(5,0,62,1,100,false,1); // No free slot.
  chip.releaseNotes(1,0,62);
  chip.advance();
  assert.deepEqual(chip.slots.filter(v=>v?.releasing).map(v=>v.id),[]);
  // The newly attacked slot released before the first envelope step is already idle.
  assert.deepEqual(chip.slots.map(v=>v?.id),[1,2,3,undefined]);
  chip.releaseNotes(1,0);
  chip.advance();
  assert.deepEqual(chip.slots.filter(v=>v?.releasing).map(v=>v.id),[1]);
  chip.releaseNotes(1);
  chip.advance();
  assert.equal(chip.slots[1].releasing,false);
  assert.equal(chip.slots[2].releasing,true);
});

test('held keyboard WAV follows loop and envelope edits while Code retains its voice',()=>{
  const chip=new Mp2kInstrument();
  chip.sample={samples:Int8Array.of(10,20,30,40,50,0),rate:8000,rootKey:60,playbackRate:'fixed',
    loop:true,loopStart:0,adsr:{attack:255,decay:0,sustain:128,release:128}};
  chip.noteOn(1,0,60,8,100,true);
  chip.noteOn(2,1,60);
  chip.editSample({loopStart:1,loopEnd:3});
  chip.advance();
  chip.advance();
  const [held,code]=chip.slots;
  const read=voice=>Array.from({length:5},()=>voice.channel.readSample());
  assert.deepEqual(read(held),[10,20,30,20,30]);
  assert.deepEqual(read(code),[10,20,30,40,50]);
  chip.editSample({loopStart:3,loopEnd:5,adsr:{attack:255,decay:0,sustain:64,release:0}});
  assert.deepEqual(read(held),[20,30,40,50,40]);
  assert.equal(held.channel.envelope.level,64);
  assert.equal(code.channel.envelope.level,128);
  chip.noteOff(1);
  chip.advance();
  assert.equal(chip.slots[0],null);
});


test('three-sample loop keeps the observed high phase bits on a large frequency change',()=>{
  const read=createSampleVoice(Int8Array.of(-110,77,53,-91,118,7,-73,99),4,26758,1463);
  for(const hz of [26758,37841]) {
    read.setFrequency(hz);
    for(let i=0;i<192;i++) read();
  }
  read.setFrequency(6850048);
  // Right FIFO at offsets 608–610 in the synthetic Guilty Gear stimulus.
  assert.deepEqual(Int8Array.from({length:3},()=>(read()*125)>>8),Int8Array.of(-26,-28,-99));
});

test('WAV read position follows key pitch, fixed playback and loop wrap',()=>{
  function position(playbackRate,key,count) {
    const chip=new Mp2kInstrument();
    chip.sample={samples:new Int8Array(401),rate:8192,rootKey:60,
      playbackRate,loop:true,loopStart:37,loopEnd:200,adsr:{attack:255,decay:255,sustain:255,release:128}};
    chip.noteOn(1,0,key);
    chip.render(new Int8Array(count),new Int8Array(count));
    return chip.slots[0].channel.readSample.position;
  }
  assert.equal(position('pitched',60,100),61);
  assert.equal(position('pitched',72,100),122);
  for (const key of [60,72]) {
    assert.equal(position('fixed',key,100),100);
    assert.equal(position('fixed',key,200),37);
  }
});

test('held square retains its slot at zero volume and picks up the new route', () => {
  const chip=new Mp2kInstrument({trackPresetsOnly:true});
  chip.trackSamples[0]={type:'square1',duty:2};
  chip.trackControls[0].volume=0;
  chip.noteOn(1,0,67,8,127);
  chip.advance();
  const held=chip.square;
  assert.equal(held.env.register,0x08);
  Object.assign(chip.trackControls[0],{volume:127,pan:42});
  for (let i=0;i<6;i++) chip.advance();
  assert.equal(held.env.register,0x08);
  chip.advance();
  assert.equal(chip.square,held);
  assert.equal(held.env.register,0xf8);
  assert.equal(held.register,0x08);
  chip.trackControls[0].pan=85;
  chip.advance();
  assert.equal(held.route,0x10);
  assert.equal(held.register,0xf8);
  for (let i=0;i<7;i++) chip.advance();
  chip.trackControls[0].volume=126;
  chip.advance();
  assert.equal(held.route,0x01);
});

test('held PSG pitch writes preserve square phase and noise shift state', () => {
  const osc=new SquareOutput();
  const held={id:1,duty:2,hz:squareFrequency(67),register:0x88,trigger:1};
  for (let i=0;i<17;i++) osc.next(held,48000);
  const phase=osc.phase,hz=squareFrequency(67.5);
  osc.next({...held,hz},48000);
  assert.ok(Math.abs(osc.phase-(phase+hz/48000)%1)<1e-10);
  assert.equal(osc.level,8);

  const noise=new NoiseOutput();
  const voice={...held,nr43:0x25};
  for (let i=0;i<100;i++) noise.next(voice,48000);
  const bits=noise.bits,oldPhase=noise.phase;
  const clock=262144/4/4;
  noise.next({...voice,nr43:0x24},48000);
  assert.equal(noise.clock,clock);
  const stepped=oldPhase+clock/48000>=1;
  const feedback=(bits^(bits>>1))&1;
  assert.equal(noise.bits,stepped ? (bits>>1)|(feedback<<14) : bits);
});

test('observing PCM competition preserves FIFO output and reports mapped keys',()=>{
  function run(watch) {
    const chip=new Mp2kInstrument();
    chip.setVoiceLimit(1);
    const sample={...reedSource,loop:true,loopStart:0};
    chip.trackSamples[0]={keys:{62:{playKey:60,sample},64:{playKey:67,sample}}};
    const decisions=[];
    if (watch) chip.onPcmConflict=(slot,incoming,slots)=>decisions.push([
      slot,incoming.key,incoming.playKey,slots[0].key,slots[0].playKey,slots[0].releasing
    ]);
    const a=new Int8Array(4*chip.frameLength),b=new Int8Array(a.length);
    function frame(i) {
      const start=i*chip.frameLength,end=start+chip.frameLength;
      chip.render(a.subarray(start,end),b.subarray(start,end));
    }
    chip.noteOn(1,0,62,10,83);frame(0);
    chip.noteOn(2,1,66,9);frame(1);
    chip.noteOn(3,0,64,12);frame(2);
    chip.noteOff(3);chip.noteOn(4,1,69,2);frame(3);
    return {decisions,a,b};
  }
  const observed=run(true),plain=run(false);
  assert.deepEqual(observed.decisions,[[-1,66,66,62,60,false],[0,64,67,62,60,false],[0,69,69,64,67,true]]);
  assert.ok(observed.a.some(Boolean));
  assert.deepEqual(observed.a,plain.a);
  assert.deepEqual(observed.b,plain.b);
});

test('PCM reader inspection retains unsigned high phase bits and tracks frequency changes',()=>{
  const voice=createSampleVoice(Int8Array.from([0,40,80,0]),0,1,0x80000015);
  voice();
  assert.equal(voice.phase,0x80000015);
  const pos=voice.position;
  voice.setFrequency(17,1);
  assert.equal(voice.frequency,17);
  assert.equal(voice.position,pos);
  assert.equal(voice.phase,0x80000015);
});
