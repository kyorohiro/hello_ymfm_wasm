// SPDX-License-Identifier: BSD-3-Clause
// Mix one FIFO sample. Gains are the already-resolved per-voice coefficients.
export function mixPcm8(samples, gains) {
  if (samples.length !== gains.length) throw new RangeError('Expected one gain per sample');
  let total = 0;
  for (let i = 0; i < samples.length; i++) {
    total += (samples[i] * gains[i]) >> 8;
  }
  return (total << 24) >> 24;
}
