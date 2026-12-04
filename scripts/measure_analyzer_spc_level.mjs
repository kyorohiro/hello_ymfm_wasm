// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import factory from '../docs/generated/spc_wasm.js';
import {SpcCore, SPC_SAMPLE_RATE} from '../docs/js/spc.js';
import {buildPcmCalibrationReference} from './soundchip_calibration_pcm.mjs';

export async function measureAnalyzerSpc(targetAmplitude) {
  const wasmBinary = await readFile(new URL('../docs/generated/spc_wasm.wasm', import.meta.url));
  const core = await SpcCore.create({moduleFactory:factory, moduleOptions:{wasmBinary}});
  try {
    const reference = buildPcmCalibrationReference('spc', 440);
    const run = new (async function() {}).constructor('createSoundChip', 'context', reference.setup);
    await run(async () => ({loadSPC:bytes => core.load(bytes), play() {}}), {});
    const left = new Float32Array(SPC_SAMPLE_RATE), right = left.slice();
    core.renderInto(left, right);
    core.renderInto(left, right);
    assert.deepEqual(left, right);
    const amplitude = (Math.max(...left) - Math.min(...left)) / 2;
    const gain = Number((targetAmplitude / amplitude).toFixed(6));
    assert.ok(gain > 0 && gain <= 4.8);
    return gain;
  } finally {
    core.dispose();
  }
}
