// SPDX-License-Identifier: BSD-3-Clause
export const revisions = ['2.00', '3.50', '4.25', '5.00', '5.02'];
export const controls = [
  'TOGGLE_TABLE', 'TOGGLE_TIE', 'NEXT_TABLE', 'TOGGLE_OCTAVE',
  'NOTE_STATE', 'TEMPO', 'GATE', 'VOL', 'INSTR', 'OCTAVE',
  'GLOBAL_TRANSPOSE', 'TRANSPOSE', 'BEND', 'PORTAMENTO'
];
export const settings = ['PAN', null, 'MASTER_VOL', null, null, null, null, null];

// The two measured programs dispatch $19 to different handlers.
export function supportsCommand(version,name) {
  if (name === 'TL_BIAS') return version === '4.25';
  if (name === 'SKIP_BYTE') return version === '2.00';
  if (name === 'MASTER_VOL') return version !== '2.00';
  return true;
}

export function usesRelativeBranches(version) {
  if (!revisions.includes(version)) throw new RangeError('Unsupported CPS1 revision: ' + version);
  return version === '5.00' || version === '5.02';
}

export function octaveOffset(noteFlags, octave = noteFlags & 7) {
  return ((12 * octave) & 255) + ((noteFlags & 8) ? 24 : 0);
}
