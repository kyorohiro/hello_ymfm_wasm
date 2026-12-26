// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {stroke,sample,loadWave} from './wave.js';
import {tableWave} from './instrument.js';
import {traceFlow,compilePulseFlow} from './flow.js';

const wave=Uint8Array.from({length:16},(_,i)=>17*i);
const vibrato={address:0x5200,bytes:Uint8Array.of(1,255,1,1,0,0,82)};
const settings={volume:{address:0x5100,bytes:Uint8Array.of(255,130)},vibrato,
  wave:{address:0x5500,bytes:wave}};

test('draw in both directions and preserve adjacent nibbles',()=>{
  const bytes=new Uint8Array(16);
  stroke(bytes,{x:0,y:0},{x:15,y:15});
  stroke(bytes,{x:31,y:0},{x:16,y:15});
  for(let i=0;i<32;i++)assert.equal(sample(bytes,i),Math.min(i,31-i));
  stroke(bytes,{x:0,y:0},{x:0,y:15});
  assert.equal(bytes[0],0xf1);
  assert.equal(bytes[15],0x10);
  assert.throws(()=>stroke(bytes,{x:32,y:0},{x:0,y:0}),RangeError);
  assert.throws(()=>loadWave(bytes.slice(1)),/16/);
  assert.throws(()=>tableWave(()=>{},{wave,level:1,vibrato}),/level/);
});

test('85 CH3 keys match E8, E0, note and E4 updates in Loop trace',()=>{
  const log=[];
  const two=traceFlow(Uint8Array.of(0,255),0x5000);
  for(const level of [0,32,64,96]){
    const voice=tableWave((r,v)=>log.push([r,v]),{wave,vibrato,level});
    for(let i=0;i<=84;i++){
      const three=traceFlow(Uint8Array.of(232,0,85,224,level,208+Math.floor(i/12),i%12,255),0x5400,3);
      const calls=compilePulseFlow(two,settings,null,three);
      voice.noteOn(36+i);
      for(let call=1;call<calls.length-1;call++){
        voice.step();
        assert.deepEqual(log.splice(0),calls[call].filter(([r])=>r>=10));
      }
      voice.noteOff();
      voice.noteOff();
      voice.step();
      assert.deepEqual(log.splice(0),[[12,0]]);
    }
  }
});

test('CH3 produces stereo output and NR32 silences it',async()=>{
  const {outputEngine}=await import('./output.mjs');
  const apu=await outputEngine(44100);
  try{
    const write=(r,v)=>apu.writeGameboyApu(r,v);
    write(22,128);write(20,119);write(21,68);
    const voice=tableWave(write,{wave,vibrato});
    voice.noteOn(60);
    for(const sounding of [true,false]){
      if(!sounding)voice.noteOff();
      apu.processFrames(4096);
      const pcm=apu.processFrames(1024);
      for(const samples of [pcm.left,pcm.right]){
        assert(samples.every(Number.isFinite));
        assert.equal(Math.max(...samples)-Math.min(...samples)>.0001,sounding);
      }
    }
  }finally{apu.dispose();}
});
