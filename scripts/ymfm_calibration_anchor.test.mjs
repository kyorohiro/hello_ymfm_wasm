import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import factory from '../docs/generated/ym2612_wasm.js';
import {Ym2612} from '../tetorica_src/runtime/ym2612.js';
import {opnPitchFromHz} from '../tetorica_src/runtime/soundchip_pitch.js';
import {buildFmCalibrationReference} from './soundchip_calibration_fm.mjs';

// Measured on the pre-3057ed7 artifact, 7.670454 MHz, float32 stereo.
test('YM2612 Mixer anchor retains its held and released PCM', async () => {
  const wasmBinary = await readFile(new URL('../docs/generated/ym2612_wasm.wasm', import.meta.url));
  const chip = await Ym2612.create({moduleFactory: factory, moduleOptions: {wasmBinary}});
  const source = {
    reset: () => chip.reset(),
    write: (port, register, value) => chip.writeRegister(register, value, port),
    setFrequency(channel, hz) {
      const {block, fnum} = opnPitchFromHz(hz, 7670454, 144);
      chip.writeRegister(0xa4 + channel, (block << 3) | (fnum >> 8));
      chip.writeRegister(0xa0 + channel, fnum & 255);
    },
  };
  try {
    const reference = buildFmCalibrationReference('ym2612', 440);
    const context = {};
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    const digest = createHash('sha256');
    for (const program of [reference.setup, reference.stop]) {
      await new AsyncFunction('createSoundChip', 'context', program)(() => source, context);
      const {left, right} = chip.generateStereo(106532);
      digest.update(Buffer.from(left.buffer, left.byteOffset, left.byteLength));
      digest.update(Buffer.from(right.buffer, right.byteOffset, right.byteLength));
    }
    assert.equal(digest.digest('hex'), '53f35f00de59997bde0cc22bb852dc226417ae62813babc43b599583dd76f87f');
  } finally {
    chip.dispose();
  }
});

test('YM2612 latches the FM bank on address writes and accepts key-on only on port 1', async () => {
  const wasmBinary = await readFile(new URL('../docs/generated/ym2612_wasm.wasm', import.meta.url));
  async function render(bank, crossData, keyPort) {
    const chip = await Ym2612.create({moduleFactory: factory, moduleOptions: {wasmBinary}});
    try {
      for (const [address, value] of [[0xb0, 7], [0xb4, 0xc0], [0x3c, 1], [0x4c, 0],
        [0x5c, 31], [0xa4, 0x22], [0xa0, 0x40]]) {
        chip.write(bank * 2, address);
        chip.write((crossData ? 1 - bank : bank) * 2 + 1, value);
      }
      chip.write(0, 0x28);
      chip.write(keyPort, 0x80 | (bank << 2));
      return chip.generateStereo(2048).left.slice();
    } finally {
      chip.dispose();
    }
  }
  for (const bank of [0, 1]) {
    const normal = await render(bank, false, 1);
    assert.ok(Math.max(...normal) - Math.min(...normal) > 0.01);
    assert.deepEqual(await render(bank, true, 1), normal);
    const ignored = await render(bank, false, 3);
    assert.equal(Math.max(...ignored), Math.min(...ignored));
  }
});
