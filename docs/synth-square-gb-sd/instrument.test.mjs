// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {tablePulse} from './instrument.js';
import {pulseFragment} from './timing.js';

const settings={
  volume:{address:0x5100,bytes:Uint8Array.of(1,242,1,146,0,0,81)},
  vibrato:{address:0x5200,bytes:Uint8Array.of(1,248,2,8,0,0,82)}
};

for(const channel of [1,2])test('keyboard CH'+channel+' matches the sequence attack and all table writes at every verified pitch',()=>{
  const map=writes=>writes.map(([r,v])=>[channel===1?r-5:r,v]);
  const writes=[];
  const voice=tablePulse((r,v)=>writes.push([r,v]),{...settings,channel});
  for(let key=36;key<=120;key++){
    const index=key-36;
    const [event]=pulseFragment(128,[index%12],settings,[Math.floor(index/12)],channel);
    voice.noteOn(key);
    assert.deepEqual(writes.splice(0),map([[6,128],...event.writes]));
    const updates=new Map(event.updates.map(u=>[u.call,u.writes]));
    for(let call=1;call<event.end;call++){
      voice.step();
      assert.deepEqual(writes.splice(0),map(updates.get(call)??[]));
    }
    voice.noteOff();
    voice.noteOff();
    for(let i=0;i<9;i++)voice.step();
    assert.deepEqual(writes.splice(0),map([[7,0]]));
  }
});

test('new key restarts both tables and invalid keys do not write',()=>{
  const writes=[];
  const voice=tablePulse((r,v)=>writes.push([r,v]),settings);
  for(const key of [35,121,60.5])assert.throws(()=>voice.noteOn(key),/MIDI/);
  assert.deepEqual(writes,[]);
  voice.noteOn(60);
  for(let i=0;i<7;i++)voice.step();
  writes.length=0;
  voice.noteOn(72);
  voice.step();voice.step();
  assert.deepEqual(writes.splice(0),[[6,128],[7,242],[8,6],[9,135]]);
  voice.step();
  assert.deepEqual(writes,[[8,254],[9,6],[7,242],[9,135]]);
});

for(const channel of [1,2])test('CH'+channel+' table audition produces stereo PCM and noteOff cuts the DAC',async()=>{
  const {outputEngine}=await import('./output.mjs');
  const apu=await outputEngine(44100);
  try{
    const write=(r,v)=>apu.writeGameboyApu(r,v);
    write(22,128);write(20,119);write(21,channel===1?17:34);
    const voice=tablePulse(write,{...settings,channel});
    voice.noteOn(60);
    const frame=i=>Math.round(i*70224*44100/4194304);
    for(let i=0;i<120;i++){
      if(i===90)voice.noteOff();
      voice.step();
      const pcm=apu.processFrames(frame(i+1)-frame(i));
      if(i===30||i===119)for(const samples of [pcm.left,pcm.right]){
        assert(samples.every(Number.isFinite));
        assert.equal(samples.some(v=>Math.abs(v)>0.0001),i===30);
      }
    }
  }finally{apu.dispose();}
});

test('CH1 uses PLAY 1 then 4 without touching sweep or CH2 registers',()=>{
  const log=[];
  const voice=tablePulse((r,v)=>log.push([r,v]),{...settings,channel:1});
  voice.noteOn(72);
  assert.deepEqual(log.splice(0),[[1,128],[2,242],[3,6],[4,135]]);
  voice.step();
  assert.deepEqual(log.splice(0),[[3,254],[4,6],[2,242],[4,135]]);
  voice.step();voice.step();
  assert.deepEqual(log,[]);
  voice.step();
  assert.deepEqual(log,[[3,14],[4,7],[2,146],[4,135]]);
  assert.throws(()=>tablePulse(()=>{},{...settings,channel:3}),/channel/);
});
