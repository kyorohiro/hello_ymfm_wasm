// SPDX-License-Identifier: BSD-3-Clause
// Delay lengths observed in the 224-sample Klonoa driver configuration.
const shortDelay = 1344;
const longDelay = 1568;

export class PcmReverb {
  constructor(depth) {
    if (!Number.isInteger(depth) || depth < 0 || depth > 127) {
      throw new RangeError('Expected a 7-bit reverb depth');
    }
    this.depth = depth;
    this.history = new Int16Array(longDelay);
    this.position = 0;
  }

  // In-place final mix. Preserve the signed 8-bit result for the next echo.
  process(right, left) {
    if (!(right instanceof Int8Array) || !(left instanceof Int8Array) || right.length !== left.length) {
      throw new TypeError('Expected matching signed PCM buffers');
    }
    for (let i = 0; i < right.length; i++) {
      const recent = (this.position + longDelay - shortDelay) % longDelay;
      const sum = this.history[this.position] + this.history[recent];
      const product = sum * this.depth;
      const echo = (product >> 9) + Number(product < 0);
      right[i] += echo;
      left[i] += echo;
      this.history[this.position] = right[i] + left[i];
      this.position = (this.position + 1) % longDelay;
    }
  }
}
