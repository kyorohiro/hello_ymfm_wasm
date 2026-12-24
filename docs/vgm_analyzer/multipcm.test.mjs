// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {renderSource} from '../../tetorica_src/cli/render.js';
import {createMultipcmPlayback} from './multipcm_playback.js';
import {createMultipcmCursor} from './multipcm_monitor.js';
import {scanMultipcmInstruments} from './multipcm_instruments.js';
import {clock,rom,play,fixture} from './multipcm_fixture.mjs';

test('MultiPCM VGM, dual chips and YM3438',async()=>{
  for(const source of [fixture(),fixture(true,true)]){
    const {bytes,warnings}=await renderSource(source);
    assert.deepEqual(warnings,[]);
    assert.ok(bytes.subarray(44,1068).some(Boolean));
    const mute=['multipcm-ch-28'];
    if(source[0x8b]&64)mute.push('multipcm-2-ch-28');
    const silent=await renderSource(source,{mute});
    assert.ok(!silent.bytes.subarray(44).some(Boolean));
  }
});
test('monitor rewinds, respects slot holes and extracts packed PCM',()=>{
  const v=fixture(true),a=createMultipcmCursor(v),b=createMultipcmCursor(v,1);
  a.seek(300);b.seek(300);
  assert.equal(a.state.active(27),0);assert.equal(b.state.active(27),1);
  a.seek(5);assert.equal(a.state.settings(27).position,2);
  for(let i=0;i<2;i++){
    const scan=scanMultipcmInstruments(v,i);
    assert.ok(scan.step());
    assert.deepEqual([...scan.items[0].pcm],i?[16560,-32608,8224,24592]:[16384,-21760,-32768,8192]);
  }
});
test('Sega bank select, pan, all slots, mute advances, invalid slot ignored',()=>{
  const engine=createMultipcmPlayback(clock);
  const {loadSampleMemory,writeRegister:w,setBank}=engine.multipcmTarget;
  const data=rom();data[0]=16;
  loadSampleMemory(data,0,0x200000);
  loadSampleMemory(Uint8Array.of(32,64,96,127),0x8000c,0x200000);
  setBank(2,8);
  for(let i=0;i<32;i++)play(w,i);
  for(let ch=0;ch<28;ch++){
    assert.equal(engine.inspection.active(ch),1);
    assert.equal(engine.inspection.decode(ch,0),8192);
    engine.setChannelMuted(ch,true);
  }
  assert.ok(!engine.processFrames(5).left.some(Boolean));
  assert.equal(engine.inspection.settings(0).position,2);
  engine.setChannelMuted(0,false);w(1,0);w(2,0);w(0,0x70);
  const {left,right}=engine.processFrames(12);
  assert.ok(!left.some(Boolean));assert.ok(right.every(x=>x>0));
});

test('YM3438 and MultiPCM each contribute audible output and mute independently',async()=>{
  const writes=[];
  const fm=(r,v)=>writes.push(0x52,r,v);
  for(const offset of [0,4,8,12]){
    fm(0x30+offset,1);fm(0x40+offset,offset?127:0);
    fm(0x50+offset,31);fm(0x80+offset,15);
  }
  fm(0xb0,7);fm(0xb4,0xc0);fm(0xa4,0x22);fm(0xa0,0x33);fm(0x28,0xf0);
  const song=fixture(false,writes);
  const fmMute='ym3438-ch-1',pcmMute='multipcm-ch-28';
  for(const mute of [[fmMute],[pcmMute],[fmMute,pcmMute]]){
    const {bytes}=await renderSource(song,{mute});
    assert.equal(bytes.subarray(44).some(Boolean),mute.length===1,mute.join(','));
  }
});

test('B5 bank ports select sparse ROM windows without C3 for playback, inspection and extraction',async()=>{
  for(const [port,value,logical,physical] of [
    [0x11,6,0x10,0x30],[0x12,5,0x18,0x28],[0x10,2,0x10,0x20],[0x10,2,0x18,0x28],
  ]){
    const data=rom();
    data[0]=logical;
    const commands=[];
    function block(high,bytes){
      commands.push(0x67,0x66,0x89,bytes.length+8,0,0,0,0,0,64,0,0,0,high,0,...bytes);
    }
    block(0,data.subarray(0,12));
    block(physical,Uint8Array.of(...new Uint8Array(12),...data.subarray(12)));
    commands.push(0xb5,port,value);
    play((p,d)=>commands.push(0xb5,p,d),0);
    commands.push(0x61,0,1,0x66);
    const song=Buffer.concat([fixture().subarray(0,256),Buffer.from(commands)]);
    song.writeUInt32LE(song.length-4,4);
    const cursor=createMultipcmCursor(song);
    cursor.seek(1);
    assert.equal(cursor.state.settings(0).start,physical*65536+12);
    const scan=scanMultipcmInstruments(song);
    assert.ok(scan.step());
    assert.equal(scan.items[0].pcm[0],16384);
    const {bytes}=await renderSource(song);
    assert.ok(bytes.subarray(44).some(Boolean));
  }
});

test('MultiPCM envelope guide agrees with render and does not change playback',()=>{
  const a=createMultipcmPlayback(clock),b=createMultipcmPlayback(clock);
  for(const chip of [a,b]){
    const data=rom();
    data.set([0x3c,0xb7,0x54,0xfa,3],7);
    const {loadSampleMemory,writeRegister}=chip.multipcmTarget;
    loadSampleMemory(data,0,data.length);
    play(writeRegister,0);
  }
  const {levels,keyOff}=a.inspection.envelope(0);
  const m=a.inspection.modulation(0);
  assert.deepEqual([m.ar,m.d1r,m.dl,m.d2r,m.krs,m.rr,m.speed,m.vibrato,m.tremolo],
    [11,7,5,4,15,10,7,4,3]);
  assert.equal(m.hz,10*44100/65536);
  const stride=Math.round(44100/keyOff);
  for(let i=0;i<levels.length;i++){
    assert.equal(a.inspection.modulation(0).level,levels[i]);
    if(i===5){
      a.inspection.envelope(0);
      assert.equal(a.inspection.modulation(0).pmPhase,5*stride*10&65535);
    }
    const n=44100-i*stride;
    for(const chip of [a,b]){
      if(n>=0 && n<stride){
        chip.inspection.advance(n);
        chip.multipcmTarget.writeRegister(0,0);
        chip.inspection.advance(stride-n);
      }else chip.inspection.advance(stride);
    }
    if(i===5)assert.deepEqual(a.inspection.settings(0),b.inspection.settings(0));
  }
  assert.ok(levels[10]>levels[0] && levels[640]<levels[320]);
  assert.deepEqual(a.processFrames(64),b.processFrames(64));
});

test('MultiPCM live register overrides and independent modulation phases',()=>{
  const chip=createMultipcmPlayback(clock),data=rom();
  const {loadSampleMemory,writeRegister:w}=chip.multipcmTarget;
  loadSampleMemory(data,0,data.length);play(w,0);
  w(2,6);w(0,0x39);
  chip.inspection.advance(10);
  w(2,10);w(0,7);w(2,7);w(0,0x86);
  chip.inspection.advance(10);
  const m=chip.inspection.modulation(0);
  assert.deepEqual([m.ar,m.d1r,m.vibrato,m.tremolo,m.pmPhase,m.amPhase],[8,6,1,7,200,100]);
  chip.reset();
  assert.equal(chip.inspection.modulation(0).level,0);
});
