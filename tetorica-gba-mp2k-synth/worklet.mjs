// SPDX-License-Identifier: BSD-3-Clause
import {Mp2kInstrument,clockHz} from './instrument.mjs';
class Mp2kProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chip = new Mp2kInstrument();
    this.phase = 0;
    this.a = new Int8Array(0);
    this.b = new Int8Array(0);
    this.right = this.left = 0;
    this.nextStatus = 0;
    this.lastStatus = '';
    this.port.onmessage = ({data:e}) => {
      if (e.type === 'sample') this.chip.sample = e.sample;
      else if (e.type === 'voices') this.chip.setVoiceLimit(e.count);
      else if (e.type === 'rate') {
        const oldDivider=this.chip.mode.divider;
        this.chip.setFrameLength(e.length);
        this.phase=Math.floor(this.phase*this.chip.mode.divider/oldDivider);
      }
      else if (e.type === 'reverb') this.chip.reverbDepth = e.depth;
      else if (e.type === 'trackControl') this.chip.trackControls[e.track][e.control] = e.value;
      else if (e.type === 'trackSample') this.chip.trackSamples[e.track] = e.sample;
      else if (e.type === 'settings' && this.chip.sample) this.chip.sample = {...this.chip.sample,...e.settings};
      else if (e.on) this.chip.noteOn(e.id,e.track,e.key,e.priority,e.velocity,e.audition);
      else this.chip.noteOff(e.id);
    };
  }
  process(_,outputs) {
    const [left,right] = outputs[0];
    const period = sampleRate * this.chip.mode.divider;
    const count = Math.floor((this.phase + left.length*clockHz)/period);
    if (this.a.length < count) {
      this.a = new Int8Array(count);
      this.b = new Int8Array(count);
    }
    this.chip.render(this.a.subarray(0,count),this.b.subarray(0,count));
    let cursor = 0;
    for (let i=0;i<left.length;i++) {
      this.phase += clockHz;
      while (this.phase >= period) {
        this.phase -= period;
        this.right = this.a[cursor]/128;
        this.left = this.b[cursor++]/128;
      }
      left[i] = this.left;
      right[i] = this.right;
    }
    if (currentFrame >= this.nextStatus) {
      this.nextStatus = currentFrame + sampleRate/40;
      const state = this.chip.slots.map(v => v ? [v.key,v.channel.envelope.stage,v.track,v.sample?.wav ?? 'Reed'] : null);
      const signature = JSON.stringify(state);
      if (signature !== this.lastStatus) this.port.postMessage(state);
      this.lastStatus = signature;
    }
    return true;
  }
}
registerProcessor('tetorica-mp2k',Mp2kProcessor);
