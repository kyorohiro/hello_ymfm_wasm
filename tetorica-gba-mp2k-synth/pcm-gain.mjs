// SPDX-License-Identifier: BSD-3-Clause
// Ordinary PCM tone, default track scaling and centered instrument pan.
export function pcmVoiceVolumes(volume, pan, velocity = 127) {
  for (const value of [volume, pan, velocity]) {
    if (!Number.isInteger(value) || value < 0 || value > 127) throw new RangeError('Expected a 7-bit track control');
  }
  const right = (volume * (2 * pan)) >> 7;
  const left = (volume * (255 - 2 * pan)) >> 7;
  return {
    right: (right * velocity * 128) >> 14,
    left: (left * velocity * 127) >> 14,
  };
}

export function pcmEnvelopeGains(volumes, envelope, master) {
  if (!Number.isInteger(master) || master < 0 || master > 15) throw new RangeError('Expected a 4-bit master volume');
  if (!Number.isInteger(envelope) || envelope < 0 || envelope > 255) throw new RangeError('Expected an 8-bit envelope');
  const level = (envelope * (master + 1)) >> 4;
  return {right:(volumes.right * level) >> 8, left:(volumes.left * level) >> 8};
}
