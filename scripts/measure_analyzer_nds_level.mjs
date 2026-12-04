// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {instantiateSkyEmu} from '../docs/synth-nitro-ds/nds-skyemu-wasm.js';

// Boot the original ARM7 fixture using the shipped 2SF renderer. Use one
// centered, full-level PCM16 sine, matching the other PCM reference sources.
export async function measureAnalyzerNds(targetAmplitude) {
  const rom = execFileSync('python3', ['-B', '-c', [
    'from make_fixture import *',
    'import sys',
    'rom, patch = make_rom()',
    'timer, control = struct.unpack("<II", note_registers(440, 64))',
    'struct.pack_into("<II", rom, patch, timer, control | 127)',
    'struct.pack_into("<32h", rom, ARM7_OFFSET + PCM_OFFSET, *[round(32767 * math.sin(i * math.tau / 32)) for i in range(32)])',
    'sys.stdout.buffer.write(rom)',
  ].join('\n')], {cwd:new URL('./nds-2sf/', import.meta.url)});
  const wasm = await readFile(new URL('../docs/synth-nitro-ds/generated/skyemu-2sf.wasm', import.meta.url));
  const core = instantiateSkyEmu(await WebAssembly.compile(wasm));
  const image = core.malloc(rom.length), output = core.malloc(2048 * 4);
  new Uint8Array(core.memory.buffer, image, rom.length).set(rom);
  assert.equal(core.nds_2sf_open(image, rom.length, 0), 1);
  let amplitude = 0;
  for (let i = 0; i < 12; i++) {
    assert.equal(core.nds_2sf_render(output, 2048), 2048);
    if (i < 6) continue;
    const samples = new Int16Array(core.memory.buffer, output, 4096);
    let sum = 0;
    for (let side = 0; side < 2; side++) {
      let low = 32767, high = -32768;
      for (let j = side; j < samples.length; j += 2) {
        low = Math.min(low, samples[j]); high = Math.max(high, samples[j]);
      }
      sum += (high - low) / (2 * 32768);
    }
    amplitude += sum / 2;
  }
  const gain = Number((targetAmplitude / (amplitude / 6)).toFixed(6));
  assert.ok(gain > 0 && gain <= 4.8);
  return gain;
}
