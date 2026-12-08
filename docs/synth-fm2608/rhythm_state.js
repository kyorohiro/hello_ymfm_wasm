// SPDX-License-Identifier: BSD-3-Clause
// Rhythm samples are one-shots. A start write can retrigger a voice without a stop.
export function createRhythmCommands() {
  const starts = new Uint32Array(6);
  let written = 0, gates = 0;
  return {
    reset() { starts.fill(0); written = gates = 0; },
    write(value) {
      const mask = value & 63;
      written |= mask;
      if (value & 128) { gates &= ~mask; return; }
      gates |= mask;
      for (let i = 0; i < 6; i++) if (mask & (1 << i)) starts[i]++;
    },
    snapshot(registers) {
      return {volume: registers[0x11] & 63, voices: Array.from(starts, (startCount, channel) => {
        const level = registers[0x18 + channel], bit = 1 << channel, gate = Boolean(gates & bit);
        return {channel, volume: level & 31, left: Boolean(level & 128), right: Boolean(level & 64),
          gate, startCount, lastCommand: written & bit ? (gate ? 'Start' : 'Stop') : '—'};
      })};
    },
  };
}
