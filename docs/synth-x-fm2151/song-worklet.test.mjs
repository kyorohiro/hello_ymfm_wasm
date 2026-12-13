// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {vgmBytes} from '../../tetorica_src/runtime/test-support/vgm-mock.js';

import {song} from '../../test/support/x-mdx-score.mjs';
import {mdxPlayback} from './mdx-playback.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';

globalThis.sampleRate = 48000;
let Processor;
globalThis.registerProcessor = (_, ctor) => { Processor = ctor; };
globalThis.AudioWorkletProcessor = class {
  port = {postMessage: message => {
    if (message.error) this.fail(Error(message.error));
    if (message.ready) this.ready();
    if (message.monitor) this.monitor = message.pcm;
  }};
  initialized = new Promise((resolve, reject) => { this.ready = resolve; this.fail = reject; });
};
await import('./song-worklet.js');
async function createProcessor(bytes = vgmBytes([0x62, 0x66]), stereoPcm8 = true) {
  const header = stereoPcm8 ? {okim6258Clock: 8000000, okim6258Flags: 6, totalSamples: 44100}
    : new Ym2612VGM(bytes).header;
  const pcmBinary = await readFile(new URL('../generated/okim6258_wasm.wasm', import.meta.url));
  const processor = new Processor({processorOptions: {
    bytes, header, pcmBinary, stereoPcm8, levels: [1, 1],
  }});
  await processor.initialized;
  return processor;
}

test('paused stereo PCM8 preview follows the displayed chip across checkpoint restore', async () => {
  const processor = await createProcessor();
  try {
    const targets = processor.player.engine.vgmTargets;
    const left = targets.okim6258, right = targets.resolveChip('okim6258', 1);
    const streams = processor.player.parser.streams;
    function preview(pan, expected) {
      processor.setPaused(true);
      assert.equal(processor.monitor.pan, pan);
      assert.deepEqual([...processor.monitor.sample], expected);
      processor.audition({sample: 'play'});
      const output = [new Float32Array(128), new Float32Array(128)];
      processor.process([], [output]);
      const audible = output.map(channel => channel.some(value => Math.abs(value) > 1e-5));
      assert.deepEqual(audible, [pan === 1, pan === 2]);
      processor.setPaused(false);
    }
    left.writeRegister(2, 1);
    right.writeRegister(2, 2);
    left.writeRegister(0, 2);
    right.writeRegister(0, 2);
    left.writeRegister(1, 0x66);
    right.writeRegister(1, 0x77);
    const saved = processor.player.saveState();
    const stream = (chipType, data) => ({chipType, register: 1, active: true, dataOffset: 0,
      dataLength: data.length, stepSize: 1, data: Uint8Array.from(data)});
    // Put the right stream first so insertion order cannot choose the preview.
    streams.set(1, stream(0x97, [0x77, 0x33]));
    streams.set(0, stream(0x17, [0x66, 0x44]));
    preview(1, [0x66, 0x44]);
    left.writeRegister(0, 1);
    preview(2, [0x77, 0x33]);
    right.writeRegister(1, 0x12);
    processor.player.loadState(saved);
    left.writeRegister(0, 1);
    preview(2, [0x77]);
  } finally {
    processor.dispose();
  }
});

test('left and right PCM8 previews play at each captured X68000 clock and divider', async () => {
  const processor = await createProcessor();
  try {
    const targets = processor.player.engine.vgmTargets;
    const chips = [targets.okim6258, targets.resolveChip('okim6258', 1)];
    // 256 bytes of non-silent ADPCM encode 512 samples at the chip clock/divider.
    const byteCount = 256;
    for (const [side, chip] of chips.entries()) {
      for (const [clock, code, divisor] of [[4000000,0,1024], [4000000,1,768],
        [8000000,0,1024], [8000000,1,768], [8000000,2,512]]) {
        for (let i = 0; i < 4; i++) chip.writeRegister(8 + i, (clock >>> (8 * i)) & 255);
        chip.writeRegister(12, code);
        chip.writeRegister(2, side + 1);
        chip.writeRegister(0, 2);
        for (let i = 0; i < byteCount; i++) chip.writeRegister(1, 0x77);
        processor.setPaused(true);
        assert.equal(processor.monitor.clock, clock);
        assert.equal(processor.monitor.divisor, divisor);
        processor.audition({sample: 'play'});
        const expectedEnd = byteCount * 2 * sampleRate * divisor / clock;
        let lastAudible = -1;
        for (let frame = 0; frame < expectedEnd + 256; frame += 128) {
          const output = [new Float32Array(128), new Float32Array(128)];
          assert(processor.process([], [output]));
          assert(output[1 - side].every(value => value === 0));
          for (const [i, value] of output[side].entries()) {
            if (Math.abs(value) > 1e-5) lastAudible = frame + i;
          }
        }
        assert(Math.abs(lastAudible + 1 - expectedEnd) <= 1,
          'Expected ' + expectedEnd + ' output frames, measured end at ' + (lastAudible + 1));
        processor.setPaused(false);
        chip.writeRegister(0, 1);
      }
    }
  } finally {
    processor.dispose();
  }
});

test('MDX rate changes during a held MSM6258 note survive pause, audition and resume', async () => {
  const length = 4096;
  const pdx = new Uint8Array(768 + length);
  const view = new DataView(pdx.buffer);
  view.setUint32(0, 768);
  view.setUint32(4, length);
  pdx.fill(0x77, 768);
  // Keep one sample held through F0 -> F4 -> F0 (eight ticks per segment).
  const tied = [0xf7, 0x80, 7];
  const mdx = song([0xf1, 0], 'KIT',
    [0xed, 0, ...tied, 0xed, 4, ...tied, 0xed, 0, ...tied, 0xf1, 0]);
  const bytes = mdxPlayback(mdx, pdx);
  const player = await createProcessor(bytes, false);
  const control = await createProcessor(bytes, false);
  function render(processor) {
    const output = [new Float32Array(128), new Float32Array(128)];
    assert(processor.process([], [output]));
    return output;
  }
  try {
    for (const [block, hz] of [[10, 3906.25], [55, 15625], [96, 3906.25]]) {
      while (player.frames < block * 128) assert.deepEqual(render(player), render(control));
      const position = player.frames;
      player.setPaused(true);
      assert.equal(player.monitor.clock / player.monitor.divisor, hz);
      assert.deepEqual(player.monitor.sample, pdx.subarray(768));
      player.audition({sample: 'play'});
      const expectedEnd = 2 * length * sampleRate / hz;
      let lastAudible = -1;
      for (let frame = 0; frame < expectedEnd + 128; frame += 128) {
        const [left] = render(player);
        for (let i = 0; i < left.length; i++) if (Math.abs(left[i]) > 1e-5) lastAudible = frame + i;
      }
      assert(Math.abs(lastAudible + 1 - expectedEnd) <= 1);
      assert.equal(player.frames, position);
      player.setPaused(false);
      assert.deepEqual(render(player), render(control));
    }
  } finally {
    player.dispose();
    control.dispose();
  }
});
