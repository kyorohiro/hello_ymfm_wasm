// SPDX-License-Identifier: BSD-3-Clause
// Preview clock derived from the pinned VGMTrans V2 tempo interpretation.
export class AuditionClock {
  tempo = 32;
  carry = 0;

  // A partial tick can latch TEMPO, but must not consume a timer interval.
  frameDelay({tick, instructions, tickComplete}) {
    while (this.nextTick < tick) {
      this.nextDelay([]);
      this.nextTick++;
    }
    if (tickComplete) {
      this.nextTick++;
      return this.nextDelay(instructions);
    }
    this.updateTempo(instructions);
    return 0;
  }

  nextTick = 0;

  updateTempo(instructions) {
    for (const row of instructions) {
      if (row.mnemonic === 'TEMPO') this.tempo = row.bytes[1] * 256 + row.bytes[2];
    }
  }

  nextDelay(instructions) {
    this.updateTempo(instructions);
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
