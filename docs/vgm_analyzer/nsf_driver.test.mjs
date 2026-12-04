// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {captureNsf, readNsfHeader} from './nsf/driver.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {NesApuAudioEngine} from '../js/nesapuaudioengine.js';

const module=new WebAssembly.Module(readFileSync(new URL('./nsf/driver.wasm',import.meta.url)));
function bankedSong(){
  const bytes=new Uint8Array(128+9*4096);
  bytes.set([78,69,83,77,26,1,2,1,0,128,0,128,32,128]);
  bytes.set([0,1,2,3,4,5,6,7],112);
  // INIT stores the subtune ID, sets maximum DMC rate and enables a 17-byte sample.
  bytes.set([0x85,0,0xa9,15,0x8d,0x10,0x40,0xa9,1,0x8d,0x13,0x40,0xa9,16,0x8d,0x15,0x40,0x60],128);
  // PLAY switches $C000 to bank 8, then uses the subtune ID to restart DMC.
  bytes.set([0xa9,8,0x8d,0xfc,0x5f,0xa5,0,0x8d,0x15,0x40,0xa9,16,0x8d,0x15,0x40,0x60],160);
  bytes.fill(255,128+8*4096);
  return bytes;
}
test('NSF replays banked DPCM memory and driver writes on the NES APU',()=>{
  const {buffer}=captureNsf(module,bankedSong(),2,.08);
  const parser=new Ym2612VGM(buffer),apu=new NesApuAudioEngine();
  const enables=[], banks=[];
  let frames=0,peakDelta=0;
  for(;;){
    const e=parser.step();
    if(e.type==='end')break;
    if(e.type==='nes-apu-data'){
      banks.push([e.offset,e.data[0]]);
      apu.loadNesMemory(e.data,e.offset);
    } else if(e.type==='nes-apu-write'){
      if(e.register===21)enables.push(e.value);
      apu.writeNesApu(e.register,e.value);
    } else if(e.type==='wait'){
      const previous=apu.apu.dmc.sample;
      apu.processFrames(e.samples);
      peakDelta=Math.max(peakDelta,Math.abs(apu.apu.dmc.sample-previous));
      frames+=e.samples;
    }
  }
  assert.deepEqual(banks,[[0x8000,0x85],[0xc000,255]]);
  assert(enables.includes(1)); // the second subtune passed A=1
  assert(peakDelta>0);
  assert.equal(frames,3528);
});
test('NSF rejects PAL-only, expansion audio, invalid subtunes and a stalled driver',()=>{
  const bytes=bankedSong();
  for(const address of [122,123]){bytes[address]=1;assert.throws(()=>readNsfHeader(bytes));bytes[address]=0;}
  assert.throws(()=>captureNsf(module,bytes,3,1),/subtune/);
  bytes.set([0x4c,0x00,0x80],128);
  assert.throws(()=>captureNsf(module,bytes,1,1),/INIT/);
});
