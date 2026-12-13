// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {vgmBytes} from '../../tetorica_src/runtime/test-support/vgm-mock.js';

test('paused stereo PCM8 preview follows the displayed chip across checkpoint restore', async () => {
  let Processor, ready, fail, monitor;
  const initialized = new Promise((resolve, reject) => { ready = resolve; fail = reject; });
  globalThis.sampleRate = 48000;
  globalThis.registerProcessor = (_, ctor) => { Processor = ctor; };
  globalThis.AudioWorkletProcessor = class {
    port = {postMessage(message) {
      if (message.error) fail(Error(message.error));
      if (message.ready) ready();
      if (message.monitor) monitor = message.pcm;
    }};
  };
  await import('./song-worklet.js');
  const header = {okim6258Clock: 8000000, okim6258Flags: 6, totalSamples: 44100};
  const pcmBinary = await readFile(new URL('../generated/okim6258_wasm.wasm', import.meta.url));
  const processor = new Processor({processorOptions: {
    bytes: vgmBytes([0x62, 0x66]), header, pcmBinary, stereoPcm8: true, levels: [1, 1],
  }});
  try {
    await initialized;
    const targets = processor.player.engine.vgmTargets;
    const left = targets.okim6258, right = targets.resolveChip('okim6258', 1);
    const streams = processor.player.parser.streams;
    function preview(pan, expected) {
      processor.setPaused(true);
      assert.equal(monitor.pan, pan);
      assert.deepEqual([...monitor.sample], expected);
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
