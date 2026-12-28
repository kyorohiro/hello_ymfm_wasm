// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {liveTrack} from './keyboard.js';
import {createTemplate} from './templates.js';

test('FM uses the applied voice, carrier attenuation and MOD until release',()=>{
  const {song}=createTemplate('empty');
  const writes=[];
  const config={id:1,volume:5,mod:[1,1,2,4]};
  const track=liveTrack(song,'fm',()=>config,(...args)=>writes.push(args));
  track.play(0xa5);
  const last=reg=>writes.findLast(w=>w[0]===reg)[1];
  assert.equal(last(0xb0),20);
  assert.equal(last(0x40),28);
  assert.equal(last(0x48),17);
  assert.equal(last(0x28),240);
  const lo=last(0xa0);
  track.tick();
  assert.equal(last(0xa0),(lo+2)&255);
  track.play(null);
  assert.equal(last(0x28),0);
  config.mod=null;
  config.id=2;
  track.play(0xa5);
  assert.equal(last(0xb0),4);
  const count=writes.length;
  track.tick();
  assert.equal(writes.length,count);
});

test('PSG advances the project envelope, resets on replay and mutes on release',()=>{
  const {song}=createTemplate('empty');
  const writes=[];
  const track=liveTrack(song,'psg',()=>({id:1,volume:5,mod:[2,1,-1,4]}),v=>writes.push(v));
  track.play(0x81);
  assert.equal(writes.at(-1),0x95);
  track.tick();
  assert.equal(writes.at(-1),0x97);
  track.tick();
  assert.equal((writes.at(-1)<<4)+(writes.at(-2)&15),song.psg.periods[0]-1);
  track.play(0x81);
  assert.equal(writes.at(-1),0x95);
  track.play(null);
  track.tick();
  assert.equal(writes.at(-1),0x9f);
});

test('DAC plays to completion and a second drum replaces the active sample',()=>{
  const {song}=createTemplate('empty');
  const bytes=[];
  const chip={generateStereoView:n=>({left:new Float32Array(n),right:new Float32Array(n)})};
  const track=liveTrack(song,'dac',null,(reg,v)=>{if(reg===42) bytes.push(v);});
  track.play(129);
  track.render(chip,128,44100);
  assert.ok(bytes.length>1 && !track.ended);
  bytes.length=0;
  track.play(130);
  for(let i=0;i<100&&!track.ended;i++) track.render(chip,128,44100);
  assert.ok(track.ended);
  assert.deepEqual(Uint8Array.from(bytes),song.dac.get(130).pcm);
});
