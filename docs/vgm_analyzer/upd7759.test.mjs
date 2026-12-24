// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {createUpd7759Playback} from './upd7759_playback.js';
import {createUpd7759Cursor} from './upd7759_monitor.js';
import {selectPlaybackConfiguration} from './playback_core.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {renderSource} from '../../tetorica_src/cli/render.js';

const payload=[0x89,3,0x77,0xae,0];
const rom=[0,0,0,0,0,0,4,0,0,...payload];
function start(core){
  const w=core.upd7759Target.writeRegister;
  w(1,0);w(1,1);
}
test('ROM and host FIFO agree on ADPCM timing, nibble order and end',()=>{
  for(const clock of [640000,0x80000000+640000,0x80000000+1280000]){
    const core=createUpd7759Playback(clock);
    assert.equal(core.sampleRate(),(clock&0x7fffffff)/4);
    const {loadSampleMemory,writeRegister}=core.upd7759Target;
    if(!(clock>>>31))loadSampleMemory(rom,0,rom.length);
    start(core);
    if(clock>>>31)for(const value of [255,0,0,0,0,...payload,0])writeRegister(2,value);
    const {left,right}=core.processFrames(150);
    assert.deepEqual(left,right);
    assert.deepEqual([90,91,101,111,121,131].map(i=>left[i]*256),[0,10,29,24,2,0]);
    assert.equal(core.inspection.active(),false);
  }
});
test('ROM retrigger preserves residual clocks until reset',()=>{
  const core=createUpd7759Playback(640000);
  core.upd7759Target.loadSampleMemory(rom,0,rom.length);
  for(const expected of [91,90,91,90]){
    start(core);
    assert.equal(core.processFrames(500).left.findIndex(x=>x!==0),expected);
  }
  core.reset();
  start(core);
  core.setChannelMuted(0,true);
  assert.ok(core.processFrames(102).left.every(x=>!x));
  core.setChannelMuted(0,false);
  assert.equal(core.processFrames(1).left[0]*256,29);
});
test('bank switching, busy start, reset line and bounds',()=>{
  const core=createUpd7759Playback(640000);
  const {writeRegister:w,loadSampleMemory:load}=core.upd7759Target;
  assert.throws(()=>load(rom,1,rom.length),RangeError);
  load(rom,131072,262144);
  w(3,1);start(core);start(core);
  assert.equal(core.processFrames(92).left[91]*256,10);
  assert.equal(core.inspection.settings().starts,1);
  w(0,0);start(core);
  assert.equal(core.inspection.active(),false);
  w(0,1);start(core);
  assert.equal(core.inspection.active(),true);
});
function fixture(commands,clock=640000){
  const data=Buffer.alloc(257+commands.length);
  data.write('Vgm ');data.writeUInt32LE(data.length-4,4);
  data.writeUInt32LE(0x161,8);data.writeUInt32LE(204,0x34);
  data.writeUInt32LE(clock,0x8c);data.set(commands,256);data[data.length-1]=0x66;
  return data;
}
const block=[0x67,0x66,0x8a,rom.length+8,0,0,0,rom.length,0,0,0,0,0,0,0,...rom];
test('dual chips have independent ROM and trigger state, rewind resets cursor',()=>{
  const second=[...block];second[6]=128;
  const data=fixture([...second,0xb6,129,0,0xb6,129,1,0x61,100,0],0x40000000+640000);
  const config=selectPlaybackConfiguration(new Ym2612VGM(data));
  assert.equal(config.parts.filter(p=>p.kind==='upd7759').length,2);
  const a=createUpd7759Cursor(data),b=createUpd7759Cursor(data,1);
  a.seek(28);b.seek(28);
  assert.equal(a.settings().level,0);
  assert.equal(b.settings().level,29);
  b.seek(60);assert.equal(b.settings().playing,false);
  b.seek(28);assert.equal(b.settings().level,29);
});
test('unplayed ROM in a mixed log does not require an active µPD7759',async()=>{
  const data=fixture([...block,0x50,0x9f,0x52,0x22,0,0x61,255,0]);
  data.writeUInt32LE(3579545,12);data.writeUInt32LE(7670454,44);
  const config=selectPlaybackConfiguration(new Ym2612VGM(data));
  assert.ok(config.ignoredClocks.includes('upd7759Clock'));
  await renderSource(data,{maxSeconds:1});
});
