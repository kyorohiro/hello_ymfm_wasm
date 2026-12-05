// SPDX-License-Identifier: BSD-3-Clause
import {PsgAmplitude} from './pcm-square.mjs';

// Final NR43 writes for all 128 keys in the fingerprinted Klonoa Title rip.
const pitches=new Map([[67,0x25],[68,0x24],[69,0x17],[70,0x16],
  [72,0x14],[75,0x05],[76,0x04],[78,0x02]]);
export function noiseRegister(key,width) {
  return (pitches.get(key) ?? 0) | (width===7 ? 8 : 0);
}
export class NoiseOutput extends PsgAmplitude {
  phase=0;
  next(voice,rate) {
    const changedPitch=voice && voice.nr43!==this.voice?.nr43;
    const trigger=this.updateAmplitude(voice,rate);
    if (!voice) return 0;
    const reg=voice.nr43;
    if (trigger) {
      this.bits=0x7fff;
      this.phase=0;
    }
    if (trigger || changedPitch) {
      // The reference advances at most once per 48 kHz output sample.
      this.clock=Math.min(48000,262144/((reg&7)||0.5)/2**(reg>>4));
    }
    this.phase+=this.clock/rate;
    while (this.phase>=1) {
      this.phase--;
      const bit=(this.bits^(this.bits>>1))&1;
      this.bits=(this.bits>>1)|(bit<<14);
      if (reg&8) this.bits=(this.bits&~0x80)|(bit<<6);
    }
    return (this.bits&1 ? 1 : -1)*this.level/15;
  }
}
