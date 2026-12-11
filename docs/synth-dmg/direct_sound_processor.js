// SPDX-License-Identifier: BSD-3-Clause
// A FIFO preview consumes one signed byte per source tick and holds its value.
class DirectSoundPreview extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const {samples, rate, left, right} = options.processorOptions;
    this.samples = samples;
    this.rate = rate;
    this.left = left;
    this.right = right;
    this.index = 0;
    this.phase = 0;
    this.port.onmessage = ({data}) => {
      if (data === 'stop') this.samples = null;
      else { this.left = data.left; this.right = data.right; }
    };
  }

  process(inputs, outputs) {
    if (!this.samples) return false;
    const [left, right] = outputs[0];
    for (let i = 0; i < left.length; i++) {
      if (this.index >= this.samples.length) {
        this.port.postMessage('ended');
        return false;
      }
      const value = this.samples[this.index] / 128;
      if (this.left) left[i] = value;
      if (this.right) right[i] = value;
      this.phase += this.rate;
      this.index += Math.floor(this.phase / sampleRate);
      this.phase %= sampleRate;
    }
    return true;
  }
}
registerProcessor('tetorica-direct-sound-preview', DirectSoundPreview);
