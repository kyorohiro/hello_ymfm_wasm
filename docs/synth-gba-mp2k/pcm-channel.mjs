// SPDX-License-Identifier: BSD-3-Clause
import {PcmEnvelope} from './pcm-envelope.mjs';
import {pcmEnvelopeGains, pcmVoiceVolumes} from './pcm-gain.mjs';

// One active note. The driver supplies update boundaries and the PCM reader.
export class PcmChannel {
  constructor(readSample, adsr, {volume, pan, velocity = 127, master = 15, drumPan = 64, pseudoEcho}) {
    this.readSample = readSample;
    this.envelope = new PcmEnvelope(adsr,pseudoEcho);
    this.volume = volume;
    this.pan = pan;
    this.velocity = velocity;
    this.master = master;
    this.drumPan = drumPan;
    this.gains = {right:0,left:0};
  }

  advanceFrame({volume = this.volume, pan = this.pan} = {},panOffset=0,volumeOffset=0) {
    const volumes = pcmVoiceVolumes(volume, pan, this.velocity, this.drumPan, panOffset, volumeOffset);
    this.volume = volume;
    this.pan = pan;
    this.gains = pcmEnvelopeGains(volumes, this.envelope.advance(), this.master);
  }

  renderInto(right, left) {
    if (right.length !== left.length) throw new RangeError('Expected equal stereo buffer lengths');
    for (let i = 0; i < right.length; i++) {
      const sample = this.readSample();
      right[i] = (sample * this.gains.right) >> 8;
      left[i] = (sample * this.gains.left) >> 8;
    }
  }
}
