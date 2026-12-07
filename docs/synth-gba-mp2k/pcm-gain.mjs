// SPDX-License-Identifier: BSD-3-Clause
// Track scaling followed by optional drum-tone pan; the driver stores byte gains.
export function pcmVoiceVolumes(volume, pan, velocity = 127, drumPan = 64, panOffset = 0, volumeOffset = 0) {
  for (const value of [volume, pan, velocity, drumPan]) {
    if (!Number.isInteger(value) || value < 0 || value > 127) throw new RangeError('Expected a 7-bit track control');
  }
  const effectivePan=2*pan+panOffset;
  const volumeQ1=(volume*(128+volumeOffset))>>6;
  const right=((volumeQ1*effectivePan)>>8)&255;
  const left=((volumeQ1*(255-effectivePan))>>8)&255;
  return {
    right: ((right * velocity * (2 * drumPan)) >> 14) & 255,
    left: ((left * velocity * (255 - 2 * drumPan)) >> 14) & 255,
  };
}

export function pcmEnvelopeGains(volumes, envelope, master) {
  if (!Number.isInteger(master) || master < 0 || master > 15) throw new RangeError('Expected a 4-bit master volume');
  if (!Number.isInteger(envelope) || envelope < 0 || envelope > 255) throw new RangeError('Expected an 8-bit envelope');
  const level = (envelope * (master + 1)) >> 4;
  return {right:(volumes.right * level) >> 8, left:(volumes.left * level) >> 8};
}
