// SPDX-License-Identifier: BSD-3-Clause
import {octaveOffset} from './encoding.js';

// Magic Sword rotates the selected master byte twice, keeps a nibble,
// then performs the final addition in an 8-bit register before CP 9.
export function okiAttenuation350(volume,masterAttenuation) {
  const code=((8-(volume ?? 8))+((masterAttenuation>>2)&15))&255;
  return code<9 ? code : null;
}

// Empirical SF2CE mapping, see VERIFICATION.md. A rejected NOTE leaves
// even a busy slot alone. Do not mask an out-of-range result into a start.
export function okiAttenuation425(volume,master,fade=0) {
  const offset = master == null ? 0 : master < 3 || master >= 128 ? 15 : ((66-master)>>2)&15;
  const code = 8 - (volume ?? 8) + offset + fade;
  return code >= 0 && code <= 8 ? code : null;
}

// The v4.25 sample instrument table is in the program image, separate from
// the OKI sample ROM. Keep its raw phrase byte until a note requests it.
export function readOkiInstrumentTable(bytes) {
  if (!(bytes instanceof Uint8Array)) throw TypeError('Expected OKI instrument table bytes');
  const phrases = [];
  for (let offset = 0; offset < bytes.length && phrases.length < 128; offset += 4) {
    if (!(bytes[offset] & 0x80)) break;
    if (offset + 4 > bytes.length) throw RangeError('Incomplete OKI instrument record ' + phrases.length);
    phrases.push(bytes[offset + 1]);
  }
  return phrases;
}

export function previewOkiPhrase(version, state, table) {
  let phrase;
  if (version === '5.00' || version === '5.02') {
    phrase = (state.noteCode - 1 + octaveOffset(state.noteFlags)) & 127;
    return {phrase,selectByte:128|phrase};
  } else {
    const instrument = state.instrument;
    if (instrument === null) return {reason:'Set INSTR to select a phrase'};
    if (instrument > 127) return {reason:'Instrument outside mapped range'};
    if (version === '4.25') {
      if (!table) return {reason:'Load a 4.25 instrument table'};
      if (instrument >= table.length) return {reason:'Missing table entry for INSTR ' + instrument};
      phrase = table[instrument];
    } else phrase = instrument;
  }
  if (phrase < 1 || phrase > 127) return {reason:'Phrase outside mapped range (1–127)'};
  return {phrase, selectByte:0x80 | phrase};
}
