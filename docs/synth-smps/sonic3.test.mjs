// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {decode} from './driver.js';
import {startClock} from './clock.js';
import {parseSonic3,decodeSonic3,sonic3Voice,sonic3Modulations,sonic3Envelope,sonic3ModStep} from './sonic3.js';

function songWith(bytes,global=false) {
  const b=new Uint8Array(10+bytes.length+(global?0:25));
  b.set([global?0xd8:10+bytes.length,global?0x17:0x80,1,0,1,90,10,128,0,0]);
  b.set(bytes,10);
  return parseSonic3(b,'probe.8000.s3k');
}
const row=(bytes,label='FM1')=>decodeSonic3(songWith(bytes,true),0x800a,label);

test('Sonic 3 commands stay separate from the Sonic 2 decoder and clock',()=>{
  const song=songWith([0xe3]);
  assert.throws(()=>decode(song,0x800a,'FM1'),/decodeSonic3/);
  assert.throws(()=>startClock(song),/Sonic 3/);
  assert.equal(row([0xe3]).name,'END MUTE');
  assert.equal(row([0xf9]).name,'RETURN');
  assert.equal(row([0xeb,0,34,128]).target,0x8022);
  assert.equal(row([0xff,3,0,0,2,1,2]).next,0x8011);
  assert.throws(()=>row([0xff,8]),/Unknown/);
  assert.throws(()=>row([0xef,128]),/Truncated/);
  assert.equal(row([0xf1,4,2],'PSG2').modulation,4);
  assert.equal(row([0xf1,4,2]).modulation,2);
  assert.equal(row([0xf4,7]).modulation,7);
});
test('Sonic 3 FM selection distinguishes local, shared and explicit song references',()=>{
  const local=songWith([0xef,0]),global=songWith([0xef,0],true);
  local.bytes[12]=42;
  const bank=new Uint8Array(25).fill(17),voice=row([0xef,0]);
  assert.equal(sonic3Voice(local,voice,bank)[0],42);
  assert.equal(sonic3Voice(global,voice,bank)[0],17);
  assert.throws(()=>sonic3Voice(global,voice),/Missing/);
  const ext=row([0xef,128,129]),songs=new Map([[129,global]]);
  assert.throws(()=>sonic3Voice(local,ext,bank,songs),/unverified/);
  local.bankId=global.bankId=4;
  assert.equal(sonic3Voice(local,ext,bank,songs)[0],17);
  assert.equal(row([0xef,128,9],'PSG1').envelope,9);
  assert.throws(()=>sonic3Voice(local,row([0xef,1])),/Missing/);
});
test('Modulat.lst uses record order and rejects truncated records',()=>{
  const input=Uint8Array.from([...new TextEncoder().encode('LST_ENV'),8,
    ...Array.from({length:8},(_,i)=>[1,65,2,i,131]).flat()]);
  const bank=sonic3Modulations(input);
  assert.throws(()=>sonic3Modulations(input.slice(0,-1)),/Invalid/);
  const env=sonic3Envelope(bank,2);
  assert.equal(env.step(65535),0);
  assert.equal(env.step(100),null);
  assert.equal(env.state.held,true);
});
test('Retail loop and multiplier read low memory. Signed offsets wrap at 16 bits',()=>{
  const state=()=>({index:0,multiplier:0});
  const memory={low:i=>i===1?2:0,atIndex:()=>255};
  assert.equal(sonic3ModStep([130,7,3],state(),100,memory),103);
  assert.equal(sonic3ModStep([132,7,3],state(),100,memory),109);
  assert.equal(sonic3ModStep([130,0],state(),0,memory),65535);
  assert.throws(()=>sonic3ModStep([130,0],state(),0),/memory/);
  assert.throws(()=>sonic3ModStep([128],state(),0),/loop/);
});

import {sonic3FM,sonic3PSG} from './sonic3_fm.js';

function fmProbe(sequence) {
  const voice=14+sequence.length, bytes=new Uint8Array(voice+25);
  bytes.set([voice,128,2,0,1,90,14,128,0,0,14,128,0,4,...sequence]);
  bytes.set([2,130,3,131],voice+21);
  const song=parseSonic3(bytes,'probe.8000.s3k');
  const driver=new Uint8Array(7168),writes=[];
  driver.set([128,2],0xb30);
  const fm=sonic3FM(song,song.tracks[1],{driver},(r,v,p)=>writes.push([r,v,p]));
  return {...fm,writes};
}

test('Sonic 3 FM loads marked TL slots, writes pitch before key on and cuts at gate',()=>{
  const {tick,writes,state}=fmProbe([0xef,0,0xe8,1,0x81,3,0xf2]);
  tick();
  assert.deepEqual(writes.slice(0,4).map(w=>w[0]),[128,132,136,140]);
  assert.deepEqual(writes.slice(-8),[
    [64,2,0],[72,6,0],[68,3,0],[76,7,0],[40,0,0],[164,2,0],[160,128,0],[40,240,0]]);
  tick();
  assert.deepEqual(writes.at(-1),[40,0,0]);
  tick(); tick();
  assert.equal(state.stopped,true);
});

test('Sonic 3 FM REST skips MOD restart and HOLD preserves that state',()=>{
  const {tick,state,writes}=fmProbe([0xf0,2,1,5,4,0x80,2,0xe7,0x81,3,0x81,3,0xf2]);
  tick(); tick();
  assert.equal(state.delay,0);
  tick(); tick();
  assert.equal(state.delay,254);
  assert.deepEqual(writes.at(-1),[160,128,0]);
  tick(); tick(); tick();
  assert.deepEqual(writes.at(-1),[160,133,0]);
});

function psgProbe(sequence,envelope=[]) {
  const bytes=Uint8Array.of(0xd8,0x17,0,3,1,90,
    24,128,0,2,0,0,24,128,0,2,0,0,24,128,0,2,0,0,...sequence);
  const song=parseSonic3(bytes,'probe.8000.s3k');
  const driver=new Uint8Array(7168),writes=[];
  driver.set([0xff,3],0xa88);
  driver.set([0,0x14],0x1387);
  driver.set(envelope,0x1400);
  const player=sonic3PSG(song,song.tracks[2],{driver},v=>writes.push(v));
  return ()=>{player.tick();return writes.splice(0);};
}

test('PSG3 sends noise control, routes level to noise, then silences tone on REST',()=>{
  const step=psgProbe([0xf3,0xe7,0x81,2,0xf3,0,0x80,2,0xf2]);
  assert.deepEqual(step(),[0xdf,0xe7,0xcf,0x3f,0xf2]);
  assert.deepEqual(step(),[0xcf,0x3f,0xf2]);
  assert.deepEqual(step(),[0xdf,0xff,0xdf]);
  assert.deepEqual(step(),[0xcf,0x3f]);
  assert.deepEqual(step(),[0xdf,0xff]);
  assert.deepEqual(step(),[]);
});

test('PSG envelope hold suppresses level writes while mute writes attenuation 15',()=>{
  for(const end of [0x81,0x83]) {
    const step=psgProbe([0xf5,1,0x81,3,0xf2],[2,end]);
    assert.deepEqual(step(),[0xcf,0x3f,0xd4]);
    const expected=end===0x81?[0xcf,0x3f]:[0xcf,0x3f,0xdf];
    assert.deepEqual(step(),expected);
    assert.deepEqual(step(),expected);
  }
});

import {sonic3DAC} from './sonic3_fm.js';
import {sonic3DACSample} from './sonic3_dac.js';

test('DAC duration repeats the previous request, REST does not stop a sample',()=>{
  const song=songWith([0xe0,128,0x81,2,2,0x80,2,0xf2]);
  const writes=[];
  const player=sonic3DAC(song,song.tracks[0],{driver:new Uint8Array(7168)},
    (...args)=>writes.push(args),id=>writes.push(id));
  const step=()=>{player.tick();return writes.splice(0);};
  const hit=[[0x28,6,0],[0x27,0,0],1];
  assert.deepEqual(step(),[[0xb6,128,1],...hit]);
  assert.deepEqual(step(),[]);
  assert.deepEqual(step(),hit);
  assert.deepEqual(step(),[]);
  assert.deepEqual(step(),[]);
  assert.deepEqual(step(),[]);
  assert.deepEqual(step(),[[0x28,6,0]]);
  assert.equal(player.state.stopped,true);
});

test('DAC uses unequal nibble intervals, signed wrap and zero delay counter rollover',()=>{
  const render=rate=>{
    const writes=[];
    sonic3DACSample(Uint8Array.of(0x81,0x77),rate,(...args)=>writes.push(args));
    return writes;
  };
  assert.deepEqual(render(1),[[91,43,128],[473,42,0],[583,42,1],
    [770,42,65],[880,42,129],[1041,43,0]]);
  assert.equal(render(0)[1][0],3788);
  assert.throws(()=>render(256),/rate/);
  assert.throws(()=>sonic3DACSample(new Uint8Array(),1,()=>{}),/DPCM/);
});

test('DAC IRQ shortens DJNZ and switches samples only after both nibbles',()=>{
  const render=(at,size=2)=>{
    const events=[];
    const next={bytes:Uint8Array.of(0x21),rate:4};
    sonic3DACSample(Uint8Array.of(0x0f,0x1e).slice(0,size),4,
      (...row)=>events.push(row),{at,cost:3328,next});
    return events;
  };
  assert.deepEqual(render(380),[
    [91,43,128],[3827,42,128],[3976,42,64],
    [4135,43,128],[4556,42,130],[4705,42,131],[4866,43,0]]);
  const levels=rows=>rows.filter(r=>r[1]===42).map(r=>r[2]);
  assert.deepEqual(levels(render(670)),[128,64,130,131]);
  assert.deepEqual(levels(render(671)),[128,64,65,33,130,131]);
  assert.deepEqual(levels(render(671,1)),[128,64]);
  assert.throws(()=>render(722,1),/outside measured/);
});

import {sonic3Clock} from './sonic3_clock.js';

function combinedProbe(dac,tempo=0) {
  const fm=20+dac.length,psg=fm+3;
  const bytes=Uint8Array.of(0xd8,0x17,2,1,1,tempo,
    20,128,0,0,fm,128,0,0,psg,128,0,0,0,0,
    ...dac,0x81,3,0xf2,0x81,3,0xf2);
  const events=[];
  const driver=new Uint8Array(7168);
  driver[0xb30]=10;
  const clock=sonic3Clock(parseSonic3(bytes,'probe.8000.s3k'),{driver},{
    ym:r=>events.push(r),psg:v=>events.push('psg'),request:id=>events.push('dac')
  });
  return {clock,events};
}

test('Sonic 3 schedules DAC before FM and PSG, delaying every wait on tempo carry',()=>{
  const {clock,events}=combinedProbe([0x81,2,0xf2],128);
  clock.tick();
  assert.deepEqual(events.splice(0),[0xa4,0xa0,'psg','psg','psg']);
  clock.tick();
  assert.deepEqual(events,[0x28,0x27,'dac',0x28,0xa4,0xa0,0x28,'psg','psg','psg']);
  clock.tick();
  assert.equal(clock.tracks[1].state.wait,3);
  assert.equal(clock.tracks[6].state.wait,3);
});

test('Sonic 3 DAC END exits the music pass once, even on the first update',()=>{
  const {clock,events}=combinedProbe([0xf2]);
  clock.tick();
  assert.deepEqual(events,[0x28]);
  assert.equal(clock.tracks[1].state.wait,1);
  clock.tick();
  assert.equal(clock.tracks[1].state.wait,3);
  assert.equal(clock.tracks[6].state.wait,3);
});

test('Sonic 3 tempo changes affect the following pass and restore needs a prior song',()=>{
  const {clock}=combinedProbe([0xff,0,91,0x80,1,0xe2,255,0xf2]);
  clock.tick();
  assert.equal(clock.state.accumulator,0);
  clock.tick();
  assert.equal(clock.state.accumulator,91);
  assert.equal(clock.state.command,255);
  assert.throws(()=>clock.tick(),/previous music/);
});

test('DAC interrupts keep absolute time across a replacement and a second delay',()=>{
  const rows=[];
  const next={bytes:Uint8Array.of(0x21,0x10),rate:4};
  const first={at:380,cost:3328,next};
  sonic3DACSample(Uint8Array.of(0x0f),4,(...row)=>rows.push(row),
    [first,{at:4810,cost:2427}]);
  assert.deepEqual(rows,[
    [91,43,128],[3827,42,128],[3976,42,64],
    [4135,43,128],[4556,42,130],[4705,42,131],
    [7358,42,132],[7507,42,132],[7668,43,0]]);
  assert.throws(()=>sonic3DACSample(next.bytes,4,()=>{},
    [first,{at:1000,cost:2427}]),/separated/);
});

test('DAC startup reads the request before marking the latch busy',()=>{
  const next={bytes:Uint8Array.of(0x21),rate:4};
  function probe(at) {
    const levels=[];
    sonic3DACSample(Uint8Array.of(0x0f,0x1e),4,
      (_,r,v)=>{if(r===42) levels.push(v);},{at,cost:3328,next});
    return levels;
  }
  assert.deepEqual(probe(130),[130,131]);
  for(const at of [131,141]) assert.deepEqual(probe(at),[128,64,65,33]);
  for(const at of [142,181,200,352]) assert.deepEqual(probe(at),[128,64,130,131]);
  for(const at of [182,188,189,199]) assert.throws(()=>probe(at),/pointer fetch/);
});

test('held interrupt during low nibble service delays the next byte',()=>{
  function render(held) {
    const times=[];
    const events=[{at:520,cost:70000}];
    if(held) events.push({at:60179,cost:2427,held:true});
    sonic3DACSample(Uint8Array.of(0x0f,0x1e),4,
      (time,reg)=>{if(reg===42) times.push(time);},events);
    return times;
  }
  const control=render(false);
  assert.deepEqual(render(true),control.map((t,i)=>i<2?t:t+2427));
});

import {renderFrame} from './audio.js';

test('Sonic 3 preview sends timed DPCM through the YM and halts at a restore request',()=>{
  const song=songWith([0x81,1,0xe2,255,0xf2]);
  song.tempo=0;
  song.folder={clock:(_,hooks)=>sonic3Clock(song,{driver:new Uint8Array(7168)},{
    ...hooks,request:id=>hooks.request(id,{rate:1,bytes:Uint8Array.of(0x81,0x77)})
  })};
  const writes=[];
  let position=0;
  const clock=startClock(song,(reg,v)=>{if(reg===42 || reg===43) writes.push([position,reg,v]);});
  const chip={sampleRate:()=>48000,generateStereoView(n) {
    assert.ok(n>0);
    position+=n;
    return {left:new Float32Array(n),right:new Float32Array(n)};
  }};
  assert.equal(renderFrame(clock,chip).left.length,800);
  assert.deepEqual(writes,[[2,43,128],[7,42,0],[8,42,1],[11,42,65],[12,42,129],[14,43,0]]);
  assert.equal(clock.dac.active,false);
  renderFrame(clock,chip);
  assert.ok(clock.restore && clock.ended);
  clock.tick();
  assert.equal(clock.frame,2);
});

test('Sonic 3 interruption freezes BGM, rejects nested requests and fades for 128 updates',()=>{
  const song=songWith([128,120,128,120,0xf2]);
  const cue=songWith([128,1,0xe2,255,0xf2]);
  const songs=new Map([[0xaa,cue]]);
  song.tempo=0;
  cue.tempo=5;
  song.folder={clock:(_,hooks)=>sonic3Clock(song,{songs,driver:new Uint8Array(7168)},hooks)};
  const clock=startClock(song);
  clock.tick();
  const bgm=clock.tracks;
  assert.ok(clock.interrupt());
  assert.equal(clock.interrupt(),false);
  clock.tick();
  assert.equal(clock.oneUp,true);
  assert.notEqual(clock.tracks,bgm);
  assert.equal(clock.trigger({id:0x33}),false);
  clock.tick();
  assert.equal(bgm[0].wait,120);
  clock.tick();
  assert.equal(clock.tracks,bgm);
  assert.equal(bgm[0].wait,119);
  assert.equal(clock.accumulator,15);
  assert.equal(clock.fadeFrames,128);
  assert.equal(clock.interrupt(),false);
  for(let i=0;i<128;i++) clock.tick();
  assert.equal(clock.fadeFrames,0);
  assert.ok(clock.interrupt());
});

test('Sonic 3 drops SFX during 1UP but holds the restore-frame latch for one scan',()=>{
  const song=songWith([128,64,0xf2]);
  const cue=songWith([128,1,0xe2,255,0xf2]);
  song.tempo=cue.tempo=0;
  const c=sonic3Clock(song,{songs:new Map([[0xaa,cue]]),driver:new Uint8Array(7168)},
    {ym(){},psg(){},request(){}});
  let loads=0;
  const effect={id:0x35,start(){
    loads++;
    return [{state:{label:'FM4'},tick(){}}];
  }};
  c.trigger(effect);
  c.tick();
  assert.ok(c.effects.has('FM4'));
  c.interrupt();
  c.tick();
  assert.equal(c.effects.size,0);
  assert.equal(c.trigger(effect),false);
  c.tick();
  assert.ok(c.trigger(effect));
  c.tick();
  assert.equal(c.pending.length,1);
  assert.equal(loads,1);
  c.tick();
  assert.equal(c.pending.length,0);
  assert.equal(loads,2);
  assert.ok(c.effects.has('FM4'));
});

test('SET TRANSPOSE replaces the current offset around $40 before additive transpose',()=>{
  const {tick,state}=fmProbe([0xfb,5,0xed,0x3e,0x83,1,0xfb,2,0x81,1,0xf2]);
  tick();
  assert.equal(state.transpose,-2);
  assert.equal(state.pitch,640);
  tick();
  assert.equal(state.transpose,0);
  assert.equal(state.pitch,640);
});

for(const [name,knuckles,frames] of [['Sonic 3',false,196],['Knuckles',true,220]]) {
  test(name+' restores BGM on the sequence request and starts pending SFX one frame later',()=>{
    const song=songWith([128,64,0xf2]);
    // Synthetic rests, followed by the restore command.
    const cue=songWith([128,100,128,frames-101,0xe2,255,0xf2]);
    song.knuckles=cue.knuckles=knuckles;
    song.tempo=cue.tempo=0;
    const c=sonic3Clock(song,{songs:new Map([[0xaa,cue]]),driver:new Uint8Array(7168)},
      {ym(){},psg(){},request(){}});
    if(knuckles) assert.throws(()=>c.trigger({id:0xdc}),/Staff Roll/);
    c.tick();
    assert.ok(c.interrupt());
    const effect={id:0x35,start:()=>[{state:{label:'FM4'},tick(){}}]};
    for(let i=0;i<frames-1;i++) c.tick();
    assert.equal(c.trigger(effect),false);
    c.tick();
    assert.equal(c.active.state.command,255);
    assert.ok(c.trigger(effect));
    c.tick();
    assert.equal(c.state.fadeFrames,128);
    assert.equal(c.pending.length,1);
    c.tick();
    assert.ok(c.effects.has('FM4'));
    for(let i=1;i<128;i++) c.tick();
    assert.equal(c.state.fadeFrames,0);
  });
}
