// SPDX-License-Identifier: BSD-3-Clause
const phaseUnit = 2 ** 23;

// Nominal rate stored in the sample header in units of 1/1024 Hz.
// This pitch conversion is verified for keys 53, 60 and 67 at root 60.
export function keyFrequency(rate1024, key, rootKey) {
  return Math.floor(rate1024 / 1024 * 2 ** ((key - rootKey) / 12));
}

// The last physical byte supplies the interpolation neighbour of the last
// playable sample. It is excluded from the loop.
export function createSampleVoice(bytes, loopStart, frequency, rateCoefficient) {
  if (!(bytes instanceof Int8Array) || bytes.length < 2) throw new RangeError('Expected signed PCM with a lookahead byte');
  const length = bytes.length - 1;
  if (loopStart !== null && (!Number.isInteger(loopStart) || loopStart < 0 || loopStart >= length)) throw new RangeError('Invalid loop start');
  const step = frequency * rateCoefficient;
  if (!Number.isSafeInteger(step) || step < 0 || !Number.isSafeInteger(step + phaseUnit * length)) {
    throw new RangeError('Invalid phase increment');
  }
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
  Object.defineProperty(nextSample, 'finished', {get: () => index >= length});
  return nextSample;
}

export const createLoopVoice = createSampleVoice;
