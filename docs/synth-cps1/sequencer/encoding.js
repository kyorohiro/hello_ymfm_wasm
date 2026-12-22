// SPDX-License-Identifier: BSD-3-Clause
export const revisions = ['2.00', '3.50', '4.25', '5.00', '5.02'];
export const controls = [
  'TOGGLE_TABLE', 'TOGGLE_TIE', 'NEXT_TABLE', 'TOGGLE_OCTAVE',
  'NOTE_STATE', 'TEMPO', 'GATE', 'VOL', 'INSTR', 'OCTAVE',
  'GLOBAL_TRANSPOSE', 'TRANSPOSE', 'BEND', 'PORTAMENTO'
];
export const settings = ['PAN', null, 'MASTER_VOL', null, null, null, null, null];

// $1B–1F exist in the two measured 5.x tables. Keep skipped bytes
// distinct so that a disassembled track can be reassembled exactly.
export const lateControls = ['VIB_DEPTH','SKIP_1C','VIB_RATE','VIB_FLAGS','SKIP_1F'];
export function supportsCommand(version,name) {
  if (name==='PRIORITY') return version==='3.50';
  if (lateControls.includes(name)) return usesRelativeBranches(version);
  if (name === 'TL_BIAS') return version === '3.50' || version === '4.25';
  if (name === 'SKIP_BYTE') return version === '2.00' || usesRelativeBranches(version);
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

export function durationTable(flags, late) {
  if (flags & 0x10) return late && (flags & 0x20) ? 3 : 2;
  return flags & 0x20 ? 0 : 1;
}
