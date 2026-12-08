// SPDX-License-Identifier: BSD-3-Clause
export function readSsgRegisters(registers) {
  const mixer = registers[7];
  const channels = Array.from({length: 3}, (_, channel) => {
    const level = registers[8 + channel];
    return Object.freeze({
      period: registers[channel * 2] | (registers[channel * 2 + 1] & 15) << 8,
      tone: !(mixer & (1 << channel)), noise: !(mixer & (8 << channel)),
      level: level & 15, envelope: Boolean(level & 16),
    });
  });
  return Object.freeze({channels: Object.freeze(channels), noisePeriod: registers[6] & 31,
    envelopePeriod: registers[11] | registers[12] << 8, envelopeShape: registers[13] & 15});
}
