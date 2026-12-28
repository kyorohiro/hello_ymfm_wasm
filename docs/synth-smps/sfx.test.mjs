// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseEffect,effectBank} from './sfx.js';
import {cursor,step,parseSong} from './driver.js';
import {musicCommand} from './dac.js';
import {advance,startClock,triggerEffect,queueEffect,changeEffectMusic,restoreEffectMusic,advanceEffectQueue} from './clock.js';
import {fmProbe} from './demo.js';

test('SFX header uses physical slots and can place a voice before the first instruction',()=>{
  const fx=parseEffect(Uint8Array.of(10,128,2,1,128,5,35,128,251,9,...new Uint8Array(25),242));
  assert.equal(fx.base,32768);
  assert.equal(fx.divider,2);
  assert.equal(fx.voice,32778);
  assert.deepEqual(fx.tracks[0],{label:'FM5',control:128,channel:5,pc:32803,transpose:-5,volume:9});
  assert.equal(step(effectBank([fx]),cursor(fx.tracks[0])).name,'END');
});

test('a shared PSG entry requires its own file and can call back across regions',()=>{
  const a=parseEffect(Uint8Array.of(0,0,1,1,128,192,10,128,0,0,248,17,144,242));
  const b=parseEffect(Uint8Array.of(0,0,1,2,128,4,16,144,0,0,128,160,10,128,0,1,242,227));
  assert.equal(b.base,0x9000);
  assert.equal(b.tracks[1].label,'PSG2');
  const state=cursor(b.tracks[1]);
  assert.throws(()=>step(effectBank([b]),state),/Missing SFX/);
  const bank=effectBank([a,b]);
  assert.equal(step(bank,state).name,'CALL');
  assert.equal(step(bank,state).name,'RETURN');
  assert.equal(step(bank,state).name,'END');
  assert.ok(state.stopped);
  assert.throws(()=>bank.regionAt(a.base),/Missing/);
  assert.throws(()=>effectBank([a,a]),/Overlapping/);
});

test('invalid SFX headers, duplicate hardware slots and truncated commands are rejected',()=>{
  assert.throws(()=>parseEffect(Uint8Array.of(0,0,1,2)),/header/);
  assert.throws(()=>parseEffect(Uint8Array.of(0,0,1,1,128,3,10,0,0,0,242)),/slot/);
  assert.throws(()=>parseEffect(Uint8Array.of(0,0,1,2,128,192,16,0,0,0,128,224,16,0,0,0,242)),/slot/);
  const fx=parseEffect(Uint8Array.of(0,0,1,1,128,2,10,0,0,0,248));
  assert.throws(()=>step(effectBank([fx]),cursor(fx.tracks[0])),/Truncated/);
});


test('FM override advances BGM silently, restores its current voice and waits for the next note',()=>{
  const patch=fmProbe().slice(-25);
  const song=parseSong(Uint8Array.of(32,0,4,0,1,128,
    22,0,0,0,22,0,0,0,22,0,0,0,23,0,0,0,242,239,0,0x94,1,0x95,2,0x96,1,242,...patch));
  const writes=[];
  const clock=startClock(song,(r,v,p)=>writes.push([r,v,p]));
  advance(clock);
  const track=clock.tracks.at(-1);
  const fx=parseEffect(Uint8Array.of(15,128,1,1,128,2,10,128,0,0,239,0,0x90,2,242,...patch));
  triggerEffect(clock,fx,effectBank([fx]));
  advance(clock);
  assert.equal(clock.effects.size,1);
  writes.length=0;
  advance(clock);
  assert.equal(track.event,0x95);
  assert.deepEqual(writes,[]);
  advance(clock);
  assert.equal(clock.effects.size,0);
  assert.equal(track.fm.key,false);
  assert.deepEqual(writes.slice(0,2),[[40,2,0],[0xb2,7,0]]);
  assert.ok(!writes.some(([r,v])=>r===40 && v===242));
  advance(clock);advance(clock);advance(clock);
  assert.equal(track.fm.key,true);
});

test('PSG3 noise returns on END independently of the music tempo',()=>{
  const song=parseSong(Uint8Array.of(0,0,0,3,1,128,
    24,0,0,0,0,0,24,0,0,0,0,0,25,0,0,0,0,0,242,243,231,129,8,242));
  song.psg={periods:[64]};
  const writes=[];
  const clock=startClock(song,null,v=>writes.push(v));
  advance(clock);
  clock.tempo=0;
  const fx=parseEffect(Uint8Array.of(0,0,1,1,128,192,10,128,0,0,129,1,242));
  triggerEffect(clock,fx,effectBank([fx]));
  writes.length=0;
  advance(clock);
  assert.deepEqual(writes.slice(0,2),[223,255]);
  advance(clock);
  assert.deepEqual(writes.slice(-2),[223,231]);
  assert.equal(clock.tracks[2].wait,8);
  assert.equal(clock.effects.size,0);
});

test('missing PSG bank rejects a multi-channel request before taking an FM slot',()=>{
  const fx=parseEffect(Uint8Array.of(0,0,1,2,128,5,16,128,0,0,128,192,16,128,0,0,242));
  const clock=startClock(parseSong(fmProbe()),()=>{});
  assert.throws(()=>triggerEffect(clock,fx,effectBank([fx])),/PSG/);
  assert.equal(clock.effects.size,0);
});

function requestFixture() {
  const song=parseSong(fmProbe());
  const priority=new Uint8Array(81).fill(4);
  priority[0]=128;
  priority[1]=8;
  song.psg={sfxPriority:priority};
  const clock=startClock(song,()=>{});
  function request(name,channel=5,enqueue=false,slot) {
    const fx=parseEffect(Uint8Array.of(0,0,1,1,128,channel,10,128,0,0,0x80,3,242),name+'.sfx');
    if(enqueue) return queueEffect(clock,fx,effectBank([fx]),slot);
    return triggerEffect(clock,fx,effectBank([fx]));
  }
  return {clock,request,enqueue:(name,channel,slot)=>request(name,channel,true,slot)};
}

test('priority blocks even a free slot, accepts equal rank, and clears at track END',()=>{
  const {clock,request}=requestFixture();
  request('A1');
  advance(clock);
  assert.equal(request('A2',4),null);
  assert.equal(clock.effects.has('FM4'),false);
  assert.equal(request('A1',4),'A1.sfx');
  assert.equal(request('A0',2),'A0.sfx');
  assert.equal(clock.sfxPriority,8);
  for(let i=0;i<3;i++) advance(clock);
  assert.equal(clock.effects.has('FM4'),true);
  assert.equal(request('A2'),'A2.sfx');
});

test('only accepted Gloop requests advance the alternating gate',()=>{
  const {clock,request}=requestFixture();
  request('A1');
  assert.equal(request('DA'),null);
  for(let i=0;i<4;i++) advance(clock);
  assert.equal(request('DA'),'DA.sfx');
  assert.equal(request('DA'),null);
  assert.equal(request('DA'),'DA.sfx');
});

test('spin dash pitch saturates and the timeout is measured from the latest request',()=>{
  const {clock,request}=requestFixture();
  for(let i=0;i<14;i++) {
    request('E0');
    assert.equal(clock.effects.get('FM5').fm.transpose,Math.min(i,11));
    clock.frame+=59;
  }
  clock.frame++;
  request('E0');
  assert.equal(clock.effects.get('FM5').fm.transpose,0);
});

test('one request per interrupt even on priority rejection',()=>{
  const {clock,enqueue}=requestFixture();
  assert.equal(enqueue('A1',5),0);
  assert.equal(enqueue('A2',4),1);
  assert.equal(enqueue('A0',2),2);
  assert.throws(()=>enqueue('A2',2),/full/);
  advance(clock);
  assert.deepEqual([...clock.effects.keys()],['FM5']);
  advance(clock);
  assert.deepEqual([...clock.effects.keys()],['FM5']);
  assert.equal(clock.requests[2].effect.name,'A0.sfx');
  advance(clock);
  assert.deepEqual([...clock.effects.keys()],['FM5','FM3']);
});

test('host slots skip holes, accept replacement and favor refilled lower indices',()=>{
  const {clock,enqueue}=requestFixture();
  enqueue('A2',4,2);
  enqueue('A2',5,1);
  advance(clock);
  assert.deepEqual([...clock.effects.keys()],['FM5']);
  enqueue('A2',2,2);
  enqueue('A2',4,0);
  advance(clock);
  assert.deepEqual([...clock.effects.keys()],['FM5','FM4']);
  advance(clock);
  assert.deepEqual([...clock.effects.keys()],['FM5','FM4','FM3']);
  assert.throws(()=>enqueue('A2',5,3),/Invalid/);
});

test('bad queued effect reports its error without stopping playback or losing later requests',()=>{
  const {clock,enqueue}=requestFixture();
  const fx=parseEffect(Uint8Array.of(0,0,1,1,128,192,10,128,0,0,242));
  let failure;
  queueEffect(clock,fx,effectBank([fx]),0,(_,error)=>failure=error);
  enqueue('A2',5);
  advance(clock);
  assert.match(failure.message,/PSG/);
  advance(clock);
  assert.ok(clock.effects.has('FM5'));
});

test('normal music change stops effects, clears priority and drops slot 2',()=>{
  const {clock,request,enqueue}=requestFixture();
  request('A1');
  enqueue('A2',4,1);
  enqueue('A0',2,2);
  changeEffectMusic(clock,0x82);
  assert.equal(clock.effects.size,0);
  assert.equal(clock.sfxPriority,0);
  assert.equal(clock.requests[2],null);
  advance(clock);
  assert.deepEqual([...clock.effects.keys()],['FM4']);
  assert.throws(()=>restoreEffectMusic(clock),/No saved/);
});

test('1UP restores pending bytes but suppresses SFX through the fade',()=>{
  const {clock,request,enqueue}=requestFixture();
  enqueue('DA',4,1);
  enqueue('A0',2,2);
  changeEffectMusic(clock,0x98);
  advanceEffectQueue(clock);
  assert.equal(clock.requests[1],null);
  assert.equal(request('B5'),null);
  restoreEffectMusic(clock);
  assert.ok(clock.requests[1] && clock.requests[2]);
  for(let i=0;i<120;i++) advanceEffectQueue(clock);
  assert.equal(clock.effects.size,0);
  assert.equal(request('DA'),null);
  enqueue('DA',4);
  advanceEffectQueue(clock);
  assert.deepEqual([...clock.effects.keys()],['FM4']);
});

test('standalone 1UP detection uses the final driver index and exact rip prefix',()=>{
  const driver=new Uint8Array(4872);
  driver[0x11f5+23]=0xb5;
  assert.equal(musicCommand(driver,'music/2-15 Example.sm2'),0x98);
  assert.equal(musicCommand(driver,'2-150.sm2'),undefined);
  assert.equal(musicCommand(driver,'1-15.sm2'),undefined);
  const song={...parseSong(fmProbe()),musicId:0x98};
  assert.equal(triggerEffect(startClock(song),{},{}),null);
});
