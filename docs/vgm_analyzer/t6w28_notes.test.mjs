// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {extractPocketTimeline} from './t6w28_notes.js';

test('Pocket tone intervals follow the shared period and either audible side', () => {
  const commands = [
    0x50,0x84,0x50,0x06,0x30,0x96,0x70, // CH1 period 100, right only
    0x50,0x99,0x30,0x9f,0x70,           // pan to left at the same tick
    0x50,0x95,0x30,0xe7,0x30,0xf0,0x70, // change attenuation and noise
    0x50,0x88,0x50,0x0c,0x70,           // period 200
    0x50,0x9f,0x70,                     // both sides off
    0x30,0x91,0x50,0xd2,0x70,0x66,      // CH1 returns, CH3 zero divider
  ];
  const bytes=Buffer.alloc(0x100+commands.length);
  bytes.write('Vgm ');bytes.writeUInt32LE(0x171,8);
  bytes.writeUInt32LE(0xc0000000+3072000,12);bytes.writeUInt32LE(0xcc,0x34);
  bytes.writeUInt32LE(bytes.length-4,4);bytes.set(commands,0x100);
  const {channels,time}=extractPocketTimeline(new Ym2612VGM(bytes));
  const pitch=p=>69+12*Math.log2(3072000/(32*p*440));
  assert.equal(time,6);
  assert.deepEqual(channels.map(c=>c.name),['CH1','CH2','CH3']);
  assert.deepEqual([...channels[0].data],[0,3,pitch(100),0,3,4,pitch(200),0,5,6,pitch(200),0]);
  assert.equal(channels[1].data.length,0);
  assert.deepEqual([...channels[2].data],[5,6,pitch(1),0]);
});
