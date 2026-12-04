// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createVsuWave, vsuWaveOffset, vsuNoteOnWrites, vsuChannelRegister, VSU_REGISTERS} from '../docs/synth-vsu/vsu.js';

export async function measureAnalyzerVsu(targetAmplitude) {
  const bytes = await readFile(new URL('../docs/synth-vsu/vsu.wasm', import.meta.url));
  const {instance:{exports:core}} = await WebAssembly.instantiate(bytes);
  const frames = 4096, state = core.__heap_base.value;
  const left = state + Math.ceil(core.vsu_size()/4)*4, right = left + frames*4;
  const extra = right + frames*4 - core.memory.buffer.byteLength;
  if (extra > 0) core.memory.grow(Math.ceil(extra/65536));
  core.vsu_reset(state);
  const write = (offset,value) => core.vsu_write(state,offset,value);
  createVsuWave('sine').forEach((value,i) => write(vsuWaveOffset(0,i),value));
  write(vsuChannelRegister(0,VSU_REGISTERS.LRV), 0xff);
  write(vsuChannelRegister(0,VSU_REGISTERS.EV0), 0xf0);
  for (const [offset,value] of vsuNoteOnWrites(0,'A4')) write(offset,value);
  core.vsu_set_mix_mask(state,1);
  core.vsu_render(state,left,right,frames,44100);
  core.vsu_render(state,left,right,frames,44100);
  const pcm = new Float32Array(core.memory.buffer,left,frames);
  assert.deepEqual(pcm,new Float32Array(core.memory.buffer,right,frames));
  const amplitude = (Math.max(...pcm)-Math.min(...pcm))/2;
  const gain = Number((targetAmplitude/amplitude).toFixed(6));
  assert.ok(gain > 0 && gain <= 4.8);
  return gain;
}
