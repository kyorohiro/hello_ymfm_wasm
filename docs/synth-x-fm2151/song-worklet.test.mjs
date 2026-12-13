// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {vgmBytes} from '../../tetorica_src/runtime/test-support/vgm-mock.js';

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
async function createProcessor() {
  const header = {okim6258Clock: 8000000, okim6258Flags: 6, totalSamples: 44100};
  const pcmBinary = await readFile(new URL('../generated/okim6258_wasm.wasm', import.meta.url));
  const processor = new Processor({processorOptions: {
    bytes: vgmBytes([0x62, 0x66]), header, pcmBinary, stereoPcm8: true, levels: [1, 1],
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
