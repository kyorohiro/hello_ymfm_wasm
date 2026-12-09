// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {demoFiles} from '../pcm-demo.mjs';
import {Mp2kInstrument} from '../instrument.mjs';
import {decodeWav} from '../pcm-wav.mjs';
import {captureTrace} from './trace.mjs';

const archive = process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF ZIP path');
const files = demoFiles();
const sample = {...files.get('demo-kick.wav.json'), ...decodeWav(files.get('demo-kick.wav'))};
for (const depth of [0, 64]) {
  const fifo = captureTrace(archive, '01b Title.minigsf', 1, 'demo-kick-reverb-' + depth, 60);
  const chip = new Mp2kInstrument();
  chip.sample = sample;
  chip.reverbDepth = depth;
  chip.noteOn(1, 2, 60, 8, 127);
  const a = new Int8Array(fifo.A.length), b = new Int8Array(fifo.B.length);
  const start = 480; // First PCM update in the 224-sample reference configuration.
  chip.render(a.subarray(start), b.subarray(start));
  for (const [side, bytes] of [['A', a], ['B', b]]) {
    assert.deepEqual(bytes, Int8Array.from(fifo[side], event => event.value));
    assert(bytes.some(value => value !== 0));
    assert.equal(bytes.subarray(start + 3500).some(value => value !== 0), depth > 0);
  }
  console.log('Kick depth %d: %d matching FIFO bytes', depth, a.length + b.length);
}
