// SPDX-License-Identifier: BSD-3-Clause
const phaseUnit = 2 ** 23;

// Nominal rate stored in the sample header in units of 1/1024 Hz.
// RAM sweeps resolve 22 fractional bits before and after ratio interpolation.
export function keyFrequency(rate1024, key, rootKey, bend=0, bendRange=2) {
  const offset = key - rootKey + bend * bendRange / 64;
  const lower = Math.floor(offset);
  const fraction = offset - lower;
  const unit = 2 ** 22;
  const ratio = Math.floor(unit * 2 ** (lower / 12));
  const nextRatio = Math.floor(unit * 2 ** ((lower + 1) / 12));
  const interpolated = ratio + Math.floor(fraction * (nextRatio - ratio));
  return Math.floor(rate1024 * interpolated / (1024 * unit));
}

// The last physical byte supplies the interpolation neighbour of the last
// playable sample. It is excluded from the loop.
export function createSampleVoice(bytes, loopStart, frequency, rateCoefficient, loopEnd=bytes.length-1) {
  if (!(bytes instanceof Int8Array) || bytes.length < 2) throw new RangeError('Expected signed PCM with a lookahead byte');
  let length;
  function setLoop(start,end=bytes.length-1) {
    if (!Number.isInteger(end) || end<1 || end>=bytes.length ||
        (start!==null && (!Number.isInteger(start) || start<0 || start>=end))) throw new RangeError('Invalid loop range');
    loopStart=start;
    length=start===null ? bytes.length-1 : end;
    if (start!==null && index>=end) index=start+(index-end)%(end-start);
  }
  let step;
  function setFrequency(hz,coefficient=rateCoefficient) {
    const increment = hz * coefficient;
    if (!Number.isSafeInteger(increment) || increment < 0 || !Number.isSafeInteger(increment + phaseUnit * length)) {
      throw new RangeError('Invalid phase increment');
    }
    frequency = hz;
    rateCoefficient = coefficient;
    step = increment >>> 0;
  }
  let index = 0;
  let phase = 0;
  setLoop(loopStart,loopEnd);
  setFrequency(frequency);
  function nextSample() {
    if (index >= length) return 0;
    const first = bytes[index];
    const sample = first + (Math.imul(bytes[index + 1] - first, phase) >> 23);
    const advanced = (phase + step) >>> 0;
    index += advanced >>> 23;
    // The mixer clears bits 23–29 and carries bits 30–31 into the next sample.
    phase = advanced & 0xc07fffff;
    if (loopStart !== null && index >= length) index = loopStart + (index - length) % (length - loopStart);
    return sample;
  }
  nextSample.setLoop = setLoop;
  nextSample.setFrequency = setFrequency;
  Object.defineProperty(nextSample, 'frequency', {get: () => frequency});
  Object.defineProperty(nextSample, 'phase', {get: () => phase >>> 0});
  Object.defineProperty(nextSample, 'position', {get: () => index});
  Object.defineProperty(nextSample, 'finished', {get: () => index >= length});
  return nextSample;
}

// A fixed voice consumes exactly one PCM byte per mixer output sample.
export function createFixedVoice(bytes,loopStart,loopEnd) {
  return createSampleVoice(bytes,loopStart,phaseUnit,1,loopEnd);
}

export const createLoopVoice = createSampleVoice;
