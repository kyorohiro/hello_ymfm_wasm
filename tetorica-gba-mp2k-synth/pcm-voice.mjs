// SPDX-License-Identifier: BSD-3-Clause
const phaseUnit = 2 ** 23;

// Nominal rate stored in the sample header in units of 1/1024 Hz.
// This pitch conversion is verified for keys 53, 60 and 67 at root 60.
export function keyFrequency(rate1024, key, rootKey, bend=0, bendRange=2) {
  const offset = key - rootKey + bend * bendRange / 64;
  const lower = Math.floor(offset);
  const fraction = offset - lower;
  const ratio = 2 ** (lower / 12);
  const nextRatio = 2 ** ((lower + 1) / 12);
  return Math.floor(rate1024 / 1024 * (ratio + fraction * (nextRatio - ratio)));
}

// The last physical byte supplies the interpolation neighbour of the last
// playable sample. It is excluded from the loop.
export function createSampleVoice(bytes, loopStart, frequency, rateCoefficient) {
  if (!(bytes instanceof Int8Array) || bytes.length < 2) throw new RangeError('Expected signed PCM with a lookahead byte');
  const length = bytes.length - 1;
  if (loopStart !== null && (!Number.isInteger(loopStart) || loopStart < 0 || loopStart >= length)) throw new RangeError('Invalid loop start');
  let step;
  function setFrequency(hz,coefficient=rateCoefficient) {
    const increment = hz * coefficient;
    if (!Number.isSafeInteger(increment) || increment < 0 || !Number.isSafeInteger(increment + phaseUnit * length)) {
      throw new RangeError('Invalid phase increment');
    }
    rateCoefficient = coefficient;
    step = increment;
  }
  setFrequency(frequency);
  let index = 0;
  let phase = 0;
  function nextSample() {
    if (index >= length) return 0;
    const first = bytes[index];
    const sample = first + Math.floor((bytes[index + 1] - first) * phase / phaseUnit);
    phase += step;
    index += Math.floor(phase / phaseUnit);
    phase %= phaseUnit;
    if (loopStart !== null && index >= length) index = loopStart + (index - length) % (length - loopStart);
    return sample;
  }
  nextSample.setFrequency = setFrequency;
  Object.defineProperty(nextSample, 'finished', {get: () => index >= length});
  return nextSample;
}

// A fixed voice consumes exactly one PCM byte per mixer output sample.
export function createFixedVoice(bytes,loopStart) {
  return createSampleVoice(bytes,loopStart,phaseUnit,1);
}

export const createLoopVoice = createSampleVoice;
