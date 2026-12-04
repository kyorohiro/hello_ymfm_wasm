// SPDX-License-Identifier: BSD-3-Clause
import {CLOCK, T6W28} from '../synth-ngp/t6w28.js';

export function isPocketClock(value) {
  return (value >>> 0) === 0xc0000000 + CLOCK;
}

export function createPocketPlayback(masterVolume) {
  const rate = 44100;
  let chip = new T6W28(rate);
  let muted = false;
  const right = {write: value => chip.write(0, value)};
  return {
    sampleRate: () => rate,
    writePsg: value => chip.write(1, value),
    getVgmTarget: (type, index) => type === 'psg' && index === 1 ? right : undefined,
    reset() { chip = new T6W28(rate, chip.mutedVoices); },
    dispose() {},
    setPsgMuted(value) { muted = value; },
    setPsgChannelMuted(ch, value) {
      if (value) chip.mutedVoices |= 1 << ch;
      else chip.mutedVoices &= ~(1 << ch);
    },
    getMasterVolume: () => masterVolume,
    setMasterVolume(value) { masterVolume = value; },
    processFrames(frames) {
      const left = new Float32Array(frames), right = new Float32Array(frames);
      chip.render(left, right);
      const gain = muted ? 0 : masterVolume;
      if (gain !== 1) for (let i=0; i<frames; i++) {
        left[i] *= gain;
        right[i] *= gain;
      }
      return {left, right};
    },
  };
}
