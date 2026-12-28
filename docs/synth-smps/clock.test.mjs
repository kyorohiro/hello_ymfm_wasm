// SPDX-License-Identifier: BSD-3-Clause
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startClock,advance,startOneUp} from './clock.js';
import {parseSong} from './driver.js';
import {probe,fmProbe} from './demo.js';

function init(...bytes) {
  return startClock(parseSong(Uint8Array.of(0,0,1,0,1,128,10,0,0,0,...bytes)));
}
test('synchronized start, call and loop on second track, independent ends',()=>{
  const clock=startClock(parseSong(probe));
  advance(clock);
  assert.deepEqual(clock.tracks.map(t=>t.last.name),['END','NOTE','REST']);
  assert.equal(clock.accumulator,0);
  while(clock.frame<17) advance(clock);
  assert.deepEqual(clock.tracks.map(t=>t.stopped),[true,false,true]);
  assert.equal(clock.tracks[1].loops.get(0),1);
  while(clock.frame<33) advance(clock);
  assert.equal(clock.ended,true);
  assert.equal(clock.ticks,17);
});
test('tempo changes keep remainder, low initial tempo delays first event',()=>{
  const c=init(0xea,192,0x81,1,0xf2);
  c.tempo=c.accumulator=100;
  advance(c);
  assert.equal(c.tracks[0].last,null);
  advance(c);
  assert.equal(c.accumulator,44);
  assert.equal(c.tempo,192);
  advance(c);
  assert.equal(c.ticks,1);
  advance(c);
  assert.ok(c.ended);
});
test('duration-only reuses event, implicit duration reuses scaled value',()=>{
  const c=init(0xe5,3,0x82,1,0xe5,1,0x83,0xe7,2,0xf2);
  const t=c.tracks[0];
  for(let i=0;i<7;i++) advance(c);
  assert.equal(t.event,0x83);
  assert.equal(t.wait,3);
  for(let i=0;i<6;i++) advance(c);
  assert.equal(t.event,0x83);
  assert.equal(t.wait,2);
});
test('global divider affects subsequent tracks in same frame',()=>{
  const c=startClock(parseSong(Uint8Array.of(0,0,2,0,1,128,14,0,0,0,17,0,0,0,0xeb,4,0xf2,0x80,2,0xf2)));
  advance(c);
  assert.equal(c.tracks[1].wait,8);
});
test('duration wraps and waits 256 ticks',()=>{
  const c=init(0xe5,4,0x80,64,0xf2);
  for(let i=0;i<512;i++) advance(c);
  assert.equal(c.ended,false);
  advance(c);
  assert.equal(c.ended,true);
});
test('restore and runaway control flow do not hang',()=>{
  const c=init(0xe4);
  advance(c);
  assert.ok(c.restore && c.ended);
  assert.throws(()=>advance(init(0xf6,10,0)),/limit/);
});

test('1UP freezes music time and restores the voice at +40 attenuation without key-on',()=>{
  const bgm=parseSong(fmProbe());
  const cue={...init(0x80,2,0xe4).song,musicId:0x98};
  const writes=[];
  const clock=startClock(bgm,(...w)=>writes.push(w));
  advance(clock);
  const track=clock.tracks[1], wait=track.wait, ticks=clock.ticks;
  startOneUp(clock,cue);
  startOneUp(clock,cue);
  assert.throws(()=>startOneUp(startClock(cue),cue),/1UP/);
  for(let i=0;i<4;i++) advance(clock);
  assert.equal(clock.song,cue);
  writes.length=0;
  advance(clock);
  assert.equal(clock.song,bgm);
  assert.equal(clock.ticks,ticks);
  assert.equal(clock.tracks[1].wait,wait);
  assert.equal(track.fm.key,false);
  assert.equal(track.fm.volume,40);
  assert.ok(writes.some(([r,v])=>r===0x40 && v===64));
  assert.ok(!writes.some(([r,v])=>r===0x28 && v>=0xf0));
  for(let i=0;i<120;i++) {
    advance(clock);
    assert.equal(track.fm.volume,39-Math.floor(i/3));
  }
  assert.equal(clock.fadeFrames,1);
  advance(clock);
  assert.equal(clock.fadeFrames,0);
  assert.equal(track.fm.volume,0);
});

test('muted PSG keeps advancing the envelope while waiting for a held duration',()=>{
  const song=parseSong(probe);
  song.psg={envelopes:[null,Uint8Array.of(1,2,3,4)]};
  const clock=startClock(song,null,()=>{});
  advance(clock);
  const p=clock.tracks[2].psg;
  assert.equal(p.key,false);
  advance(clock);
  assert.equal(p.index,1);
  assert.equal(p.level,15);
});

test('another 1UP during fade preserves its delay without accumulating attenuation',()=>{
  const cue={...init(0x80,2,0xe4).song,musicId:0x98};
  for(const elapsed of [0,1,2,3,30,118,119,120]) {
    const clock=startClock(parseSong(fmProbe()),()=>{});
    advance(clock);
    const track=clock.tracks[1];
    startOneUp(clock,cue);
    for(let i=0;i<5+elapsed;i++) advance(clock);
    const wait=track.wait;
    startOneUp(clock,cue);
    for(let i=0;i<5;i++) advance(clock);
    assert.equal(clock.tracks[1],track);
    assert.equal(track.wait,wait);
    assert.equal(track.fm.volume,40);
    const delay=Math.max(0,119-elapsed)%3;
    assert.equal(clock.fadeFrames,121+delay);
    for(let i=0;i<delay;i++) advance(clock);
    assert.equal(track.fm.volume,40);
    advance(clock);
    assert.equal(track.fm.volume,39);
  }
});

test('RESTORE keeps the running drum position and discards the frozen drum',()=>{
  const cue={...init(0x81,2,0xe4).song,musicId:0x98,
    dac:new Map([[129,{pcm:new Uint8Array(32),delay:2}]])};
  const bgm={...init(0x81,10,0xf2).song,dac:new Map([[129,{pcm:new Uint8Array(8),delay:1}]])};
  const clock=startClock(bgm,()=>{});
  advance(clock);
  startOneUp(clock,cue);
  for(let i=0;i<4;i++) advance(clock);
  clock.dac.index=7;
  clock.dac.remaining=100;
  advance(clock);
  assert.equal(clock.dac.bank,bgm.dac);
  assert.equal(clock.dac.sample,cue.dac.get(129));
  assert.equal(clock.dac.index,7);
  assert.equal(clock.dac.remaining,100);
  assert.ok(clock.dac.pauseCycles>0);
  assert.ok(clock.dac.active);
});
