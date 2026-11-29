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
