// SPDX-License-Identifier: BSD-3-Clause
import { Voice } from './voice.js';
class SpeechProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.voice = new Voice();
    this.clock = 0;
    this.value = this.previous = this.gain = 0;
    this.port.onmessage = ({data}) => {
      if (data.frames) {
        this.voice.setFrames(data.frames);
        this.sequence=data.sequence;
        this.reported=undefined;
      }
      if (data.pitch !== undefined) {
        this.voice.start(data.pitch);
        this.held = true;
      }
      if (data.stop) {
        this.held = false;
        if (data.immediate) {
          this.gain = this.value = this.previous = 0;
          this.voice.active = false;
        }
      }
    };
  }
  process(inputs, outputs) {
    for (let i=0;i<outputs[0][0].length;i++) {
      this.clock += 8000/sampleRate;
      if (this.clock >= 1) {
        this.clock -= 1;
        this.previous = this.value;
        this.value = this.voice.sample();
      }
      this.gain = Math.max(0,Math.min(1,this.gain + (this.held ? 1 : -1)/(0.006*sampleRate)));
      if (!this.gain && !this.held) this.voice.active = false;
      outputs[0][0][i] = (this.previous + (this.value-this.previous)*this.clock)*this.gain;
    }
    const index = this.voice.active ? this.voice.index : -1;
    if (index !== this.reported) {
      this.reported = index;
      this.port.postMessage({sequence:this.sequence,index});
    }
    return true;
  }
}
registerProcessor('mea-voice',SpeechProcessor);
