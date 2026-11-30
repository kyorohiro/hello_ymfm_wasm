// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createNesVoiceCursor} from './nes_voice_view.js';

function cursor(name) {
  return createNesVoiceCursor(readFileSync(new URL('../../test/fixtures/' + name + '.vgm', import.meta.url)));
}

test('NES exposes pulse controls and leaves unwritten DMC controls unknown', () => {
  const view = cursor('nes-tone');
  assert.equal(view.hasFds, false);
  const start = view.read(0, false);
  assert.equal(start.channels[0].period, 253);
  assert.equal(start.channels[0].preset.pulse.duty, 0.5);
  assert.equal(start.knownRegisters[18], 0);
  assert.equal(view.read(100, false), start);
});

test('FDS Wave RAM and fixed gain follow the audible frame across a backward seek', () => {
  const view = cursor('fds-tone');
  assert.equal(view.hasFds, true);
  const start = view.read(0, false);
  assert.ok(start.waveComplete);
  assert.equal(start.channels[5].preset.fds.wave[1], 35);
  assert.equal(start.channels[5].preset.fds.volume, 32);
  assert.equal(view.read(22050, false).channels[5].preset.fds.volume, 0);
  assert.equal(view.read(22049, false).channels[5].preset.fds.volume, 32);
});

test('DMC history matches the playback core through a loop, direct DAC loads and backward seek',async()=>{
  const {createDmcWaveCursor} = await import('./nes_voice_view.js');
  const {NesApuAudioEngine} = await import('../js/nesapuaudioengine.js');
  const clock=1789773, header=Buffer.alloc(256);
  header.write('Vgm '); header.writeUInt32LE(0x171,8); header.writeUInt32LE(0xcc,0x34);
  header.writeUInt32LE(clock,0x84);
  const write=(reg,value)=>[0xb4,reg,value];
  const writes=[[16,0x4f],[17,63],[18,0],[19,0],[21,16]];
  const commands=[0x67,0x66,0xc2,3,0,0,0,0,0xc0,0x0f,...writes.flatMap(([r,v])=>write(r,v)),
    0x61,0x88,0x13,...write(21,0),...write(17,103),0x61,0x88,0x13,0x66];
  const cursor=createDmcWaveCursor(Buffer.concat([header,Buffer.from(commands)]));
  const engine=new NesApuAudioEngine({clock});
  engine.loadNesMemory(Uint8Array.of(0x0f),0xc000);
  for(const [r,v] of writes)engine.writeNesApu(r,v);
  const expected=[];
  for(let i=0;i<5000;i++){engine.processFrames(1);expected.push(Math.fround(engine.apu.dmc.sample/63.5-1));}
  const snapshot=()=>{const w=cursor.read(4999);return Array.from(w.ring,(_,i)=>w.ring[(w.end+i)%4410]);};
  assert.deepEqual(snapshot(),expected.slice(589,4999));
  assert(new Set(expected).size>2);
  const direct=cursor.read(9900);assert.equal(direct.level,103);assert(direct.ring.every(v=>v===Math.fround(103/63.5-1)));
  assert.deepEqual(snapshot(),expected.slice(589,4999));
  engine.dispose();
});

test('Pulse and noise envelope history matches each rendered frame across loop, mode change and seek',async()=>{
  const {createNesEnvelopeCursor}=await import('./nes_voice_view.js');
  const {NesApuAudioEngine}=await import('../js/nesapuaudioengine.js');
  const clock=1789773,header=Buffer.alloc(256);
  header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);header.writeUInt32LE(clock,0x84);
  const engine=new NesApuAudioEngine({clock}),commands=[],expected=[];
  function write(reg,value){engine.writeNesApu(reg,value);commands.push(0xb4,reg,value);}
  function advance(frames){
    commands.push(0x61,frames&255,frames>>8);
    for(let i=0;i<frames;i++){
      engine.processFrames(1);
      expected.push([engine.apu.square1,engine.apu.square2,engine.apu.noise].map(ch=>ch.masterVolume));
    }
  }
  write(0x15,11);write(0,0x98);write(3,8);write(4,1);write(7,8);write(12,32);write(15,8);
  advance(4200);write(23,128);advance(900);write(12,0x14);advance(500);write(12,32);advance(1500);
  const bytes=Buffer.concat([header,Buffer.from([...commands,0x66])]);
  const cursor=createNesEnvelopeCursor(bytes);
  for(const end of [4200,5550,7100,4200]){
    const s=cursor.read(end);
    for(let i=Math.max(0,end-4410);i<end;i++){
      assert.deepEqual(s.rings.map(r=>Math.round((r[i%4410]+1)*7.5)),expected[i]);
    }
    assert.deepEqual(s.modes,['Fixed','Envelope',end===5550?'Fixed':'Envelope · Loop']);
  }
  assert(expected.slice(1,4200).some((v,i)=>expected[i][2]===0 && v[2]===15 && i>1000));
  engine.dispose();
});

test('FDS gain and effective pitch follow the playing engine across vibrato, ring wrap and rewind',async()=>{
  const {fdsModulationFixture}=await import('../../test/helpers/fds_modulation_fixture.mjs');
  const {createFdsHistoryCursor}=await import('./nes_voice_view.js');
  const {NesApuAudioEngine}=await import('../js/nesapuaudioengine.js');
  const {buffer,clock,writes}=fdsModulationFixture();
  const engine=new NesApuAudioEngine({clock,fds:true}),expectedGain=[],expectedPitch=[];
  const left=new Float32Array(1),right=new Float32Array(1);
  let w=0;
  for(let i=0;i<72000;i++){
    while(w<writes.length && writes[w].time===i){engine.writeNesApu(writes[w].reg,writes[w].value);w++;}
    engine.process(left,right,1);
    expectedGain.push(Math.min(engine.fds.volGain,32)/16-1);
    let product=engine.fds.modCounter*engine.fds.sweepGain;
    if((product&15) && !(product&0x800))product+=32;
    expectedPitch.push((((product+1024)>>4)&255)/64-1);
  }
  assert(new Set(expectedGain.slice(0,22050)).size>10);
  assert(expectedPitch.slice(0,44100).every(x=>x===0));
  assert(Math.min(...expectedPitch.slice(44100))<0 && Math.max(...expectedPitch.slice(44100))>0);
  const cursor=createFdsHistoryCursor(buffer);
  for(const end of [22050,72000,22050]){
    let state;while(!(state=cursor.read(end))){}
    for(let i=end-22050;i<end;i++){
      assert.equal(state.gain[i%22050],expectedGain[i]);
      assert.equal(state.pitch[i%22050],expectedPitch[i]);
    }
  }
  engine.dispose();
});

test('Noise length expiry and envelope fade match audio and paused seeks',async()=>{
  const {nesNoiseLengthFixture}=await import('../../test/helpers/nes_noise_length_fixture.mjs');
  const {createNesEnvelopeCursor}=await import('./nes_voice_view.js');
  const {NesApuAudioEngine}=await import('../js/nesapuaudioengine.js');
  const {buffer,first,second}=nesNoiseLengthFixture();
  const cursor=createNesEnvelopeCursor(buffer,{history:false});
  const engine=new NesApuAudioEngine({clock:1789773});
  let position=0;
  for(const [writes,start] of [[first,0],[second,44100]]){
    for(const [reg,value] of writes)engine.writeNesApu(reg,value);
    for(const offset of [882,17640,44100]){
      const frames=start+offset-position;
      const left=new Float32Array(frames),right=new Float32Array(frames);
      engine.process(left,right,frames);
      position+=frames;
      if(offset===44100)continue;
      const state=cursor.read(position);
      assert.equal(state.noiseLength,engine.apu.noise.lengthCounter);
      assert.equal(state.levels[2],engine.apu.noise.masterVolume);
      const tail=left.slice(-256);
      const variation=Math.max(...tail)-Math.min(...tail);
      if(offset===882)assert(variation>0.001);
      else {
        assert(variation<0.0001);
        if(start===0){assert.equal(state.noiseLength,0);assert.equal(state.levels[2],8);}
        else {assert(state.noiseLength>0);assert.equal(state.levels[2],0);}
      }
    }
  }
  assert.equal(cursor.read(8820).noiseLength,0);
  assert.equal(cursor.read(8820).levels[2],8);
  engine.dispose();
});
