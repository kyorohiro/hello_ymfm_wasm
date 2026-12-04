// SPDX-License-Identifier: BSD-3-Clause
// One advance per driver envelope update. Coefficients are unsigned bytes.
export const defaultAdsr = Object.freeze({attack:80,decay:224,sustain:164,release:180});

export class PcmEnvelope {
  constructor({attack, decay, sustain, release}, {level = 0, frames = 0} = {}) {
    for (const value of [attack, decay, sustain, release, level, frames]) {
      if (!Number.isInteger(value) || value < 0 || value > 255) throw new RangeError('Expected an envelope byte');
    }
    Object.assign(this, {attack, decay, sustain, release});
    this.tailLevel = level;
    this.tailFrames = frames;
    this.level = 0;
    this.stage = 'attack';
  }

  keyOff() {
    if (this.stage !== 'idle' && this.stage !== 'tail') this.stage = 'release';
  }

  enterTail() {
    this.level = this.tailLevel;
    this.stage = this.level ? 'tail' : 'idle';
  }

  advance() {
    switch (this.stage) {
      case 'attack':
        this.level = Math.min(255, this.level + this.attack);
        if (this.level === 255) this.stage = 'decay';
        break;
      case 'decay':
        this.level = Math.max(this.sustain, (this.level * this.decay) >> 8);
        if (!this.level) this.enterTail();
        else if (this.level === this.sustain) this.stage = 'sustain';
        break;
      case 'release':
        this.level = (this.level * this.release) >> 8;
        if (this.level <= this.tailLevel) this.enterTail();
        break;
      case 'tail':
        if (--this.tailFrames <= 0) {
          this.level = 0;
          this.stage = 'idle';
        }
        break;
    }
    return this.level;
  }
}
