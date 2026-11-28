// SPDX-License-Identifier: BSD-3-Clause
import {Rf5c164} from '../js/rf5c164.js';

// RF5C68 and RF5C164 share their register, RAM and voice stepping model.
export async function createRf5c68Playback(clock, moduleFactory) {
  const sampleRate = 44100;
  const chip = await Rf5c164.create({clock, sampleRate, moduleFactory});
  const levels = new Uint8Array(8);
  const muted = new Uint8Array(8);
  let channel = 0;
  let enableBit = 0;

  return {
    rf5c68Target: {
      writeRegister(register, value) {
        if (register === 7) {
          enableBit = value & 0x80;
          if (value & 0x40) channel = value & 7;
        }
        if (register === 0) {
          levels[channel] = value;
          if (muted[channel]) value = 0;
        }
        chip.writeRegister(register, value);
      },
      writeMemory: (offset, value) => chip.writeMemory(offset, value),
      loadBankedMemory: (bytes, offset) => chip.loadBankedMemory(bytes, offset),
    },
    sampleRate: () => sampleRate,
    dispose: () => chip.dispose(),
    clearSampleMemory: () => chip.clearMemory(),
    reset() {
      chip.reset();
      levels.fill(0);
      channel = enableBit = 0;
    },
    setChannelMuted(index, value) {
      if (!Number.isInteger(index) || index < 0 || index >= 8) throw new RangeError('Invalid RF5C68 channel');
      muted[index] = Boolean(value);
      // Silence the envelope while the sample pointer and VGM writes continue.
      chip.writeRegister(7, enableBit | 0x40 | index);
      chip.writeRegister(0, value ? 0 : levels[index]);
      chip.writeRegister(7, enableBit | 0x40 | channel);
    },
    processFrames(frames) {
      const pcm = chip.generateStereo(frames);
      // RF5C68 discards the six low bits of the summed 16-bit stereo output.
      for (const side of [pcm.left, pcm.right]) {
        for (let i = 0; i < frames; i++) side[i] = Math.floor(side[i] * 512) / 512;
      }
      return pcm;
    },
  };
}
