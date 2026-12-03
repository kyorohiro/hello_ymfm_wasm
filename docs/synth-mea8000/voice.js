// SPDX-License-Identifier: BSD-3-Clause
import { unpack } from './frames.js';

// One voice, synthesized at the nominal 8 kHz filter clock.
export class Voice {
  constructor() {
    this.phase = 0;
    this.z1 = new Float64Array(4);
    this.z2 = new Float64Array(4);
    this.active = false;
  }
  setFrames(bytes) { this.frames = bytes.map(unpack); }
  start(pitchByte) {
    if (!this.frames?.length) return;
    this.z1.fill(0);
    this.z2.fill(0);
    this.phase = 0;
    this.pitch = pitchByte * 2;
    this.target = { ...this.frames[0], amp:0 };
    this.index = -1;
    this.active = true;
    this.advance();
  }
  advance() {
    this.previous = this.target;
    this.startPitch = this.pitch;
    const sustain = this.index >= this.frames.length - 1;
    this.index = Math.min(this.index + 1, this.frames.length - 1);
    this.target = this.frames[this.index];
    // A held final frame flattens its glide. Changing its programmed glide
    // moves to the revised endpoint once, without accumulating on each repeat.
    const glide=this.target.delta*this.target.ms/8;
    const priorGlide=sustain ? this.previous.delta*this.previous.ms/8 : 0;
    this.pitch = Math.max(0, this.pitch + glide-priorGlide);
    this.position = 0;
    this.length = this.target.ms * 8;
  }
  sample() {
    if (!this.active) return 0;
    if (this.position === this.length) this.advance();
    const t = ++this.position / this.length;
    const lerp = (a,b) => a + (b-a)*t;
    this.phase = (this.phase + lerp(this.startPitch,this.pitch)/8000) % 1;
    let signal = this.target.noise ? Math.random()*2-1 : this.phase*2-1;
    signal *= lerp(this.previous.amp,this.target.amp) * 0.12;
    for (let k=0;k<4;k++) {
      const hz = lerp(this.previous.hz[k],this.target.hz[k]);
      const radius = Math.exp(-Math.PI*lerp(this.previous.bw[k],this.target.bw[k])/8000);
      signal += 2*radius*Math.cos(2*Math.PI*hz/8000)*this.z1[k] - radius*radius*this.z2[k];
      this.z2[k] = this.z1[k];
      this.z1[k] = signal;
    }
    return Math.max(-1, Math.min(1,signal));
  }
}
