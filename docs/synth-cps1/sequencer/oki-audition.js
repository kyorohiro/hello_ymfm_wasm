// SPDX-License-Identifier: BSD-3-Clause
import {createKit} from '../kit.js';

export function createOkiAuditionRom() {
  const rom = createKit();
  // The duet selects phrase 11. Give it the original kick's ROM range.
  rom.copyWithin(11 * 8, 0, 8);
  return rom;
}

export function okiStartBytes(phrase, voice, attenuation) {
  if (!Number.isInteger(phrase) || phrase < 0 || phrase > 127 ||
      !Number.isInteger(voice) || voice < 1 || voice > 4 ||
      !Number.isInteger(attenuation) || attenuation < 0 || attenuation > 15)
    throw RangeError('Expected phrase 0–127, voice 1–4 and attenuation 0–15');
  return [0x80 | phrase, (0x10 << (voice - 1)) | attenuation];
}

export function okiStopByte(voice) {
  if (!Number.isInteger(voice) || voice < 1 || voice > 4) throw RangeError('Expected voice 1–4');
  return 8 << (voice - 1);
}

// SF2CE 4.25, one BGM and individual effects. Use the driver's ownership
// snapshot at command dispatch, not the chip's instantaneous busy bits.
export function okiStop425(control, effectMask) {
  if (control !== 0xf2 && control !== 0xf7) throw RangeError('Expected $F2 or $F7');
  if (!Number.isInteger(effectMask) || effectMask < 0 || effectMask > 15)
    throw RangeError('Expected a four-bit effect ownership mask');
  const targets = control === 0xf2 ? effectMask : 15 ^ effectMask;
  return targets ? targets << 3 : null;
}
