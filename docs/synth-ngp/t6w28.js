// SPDX-License-Identifier: BSD-3-Clause
// Stereo digital signal model; port 0 is right, port 1 is left.
export const CLOCK = 3072000;
const gain = Array.from({length:16}, (_, n) => n === 15 ? 0 : 0.2 * 10 ** (-n / 10));
export class T6W28 {
  constructor(rate, mutedVoices=0, sideMutes=[0,0]) {
    this.mutedVoices=mutedVoices;
    this.sideMutes=sideMutes; // Left and right audition masks, one bit per physical voice.
    this.ticksPerSample = CLOCK / (16 * rate);
    this.latch = [0,0];
    this.reg = [new Uint16Array(8), new Uint16Array(8)];
    for (const bank of this.reg) for (const r of [1,3,5,7]) bank[r] = 15;
    this.phase = new Float64Array(4);
    this.shift = 0x8000;
  }
  write(port, byte) {
    if (byte & 128) this.latch[port] = (byte >> 4) & 7;
    const r = this.latch[port], bank = this.reg[port];
    if (r === 6 || r & 1) bank[r] = byte & 15;
    else bank[r] = byte & 128 ? (bank[r] & 1008) | (byte & 15) : (bank[r] & 15) | ((byte & 63) << 4);
    if (port === 0 && r === 6) this.shift = 0x8000;
  }
  render(left, right, start=0, endSample=left.length) {
    const [r,l] = this.reg;
    const mode = r[6] & 3;
    const noisePeriod = mode === 3 ? 2 * (r[4] || 1) : 32 << mode;
    for (let i=start; i<endSample; i++) {
      let a=0, b=0;
      for (let ch=0; ch<3; ch++) {
        const reg=2*ch;
        const step=this.ticksPerSample / (2 * (l[reg] || 1));
        // Integrate the square wave across the host sample.
        const from=this.phase[ch], to=from+step, end=to-Math.floor(to);
        const wave=(Math.min(end,1-end)-Math.min(from,1-from))/step;
        this.phase[ch]=end;
        if(this.mutedVoices & (1<<ch))continue;
        if(!(this.sideMutes[0] & (1<<ch)))a+=gain[l[reg+1]]*wave;
        if(!(this.sideMutes[1] & (1<<ch)))b+=gain[r[reg+1]]*wave;
      }
      this.phase[3]+=this.ticksPerSample/noisePeriod;
      while (this.phase[3]>=1) {
        this.phase[3]--;
        const bit=(r[6]&4 ? (this.shift>>1)^(this.shift>>2) : this.shift)&1;
        this.shift=(this.shift>>>1)|(bit<<15);
      }
      const noise=(this.mutedVoices & 8)?0:(this.shift&1)*2-1;
      left[i]=a+((this.sideMutes[0]&8)?0:gain[l[7]]*noise);
      right[i]=b+((this.sideMutes[1]&8)?0:gain[r[7]]*noise);
    }
  }
}
