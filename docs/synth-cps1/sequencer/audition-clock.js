// SPDX-License-Identifier: BSD-3-Clause
// Preview clock derived from the pinned VGMTrans V2 tempo interpretation.
export class AuditionClock {
  tempo = 32;
  carry = 0;

  nextDelay(instructions) {
    for (const row of instructions) {
      if (row.mnemonic === 'TEMPO') this.tempo = row.bytes[1] * 256 + row.bytes[2];
    }
    if (this.carry >= 256) {
      this.carry -= 256;
      return 0;
    }
    if (!this.tempo) return Infinity;
    const iterations = Math.ceil((256 - this.carry) / this.tempo);
    this.carry += iterations * this.tempo - 256;
    return iterations * 16;
  }
}
