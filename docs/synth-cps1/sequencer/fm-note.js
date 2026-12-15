// SPDX-License-Identifier: BSD-3-Clause
import {octaveOffset} from './encoding.js';
import {opmPitchFromSteps} from '../../js/soundchip_pitch.js';
import {createYm2151RegisterClient} from '../../js/playground_ym2151.js';

// Isolated register sink. The preview uses a neutral instrument and the existing
// pitch encoder; it never sends writes to the live Synth or either worklet.
export function previewFmNote(channel, state, globalTranspose, followsTie, keyMask = 15) {
  const {noteFlags, noteCode, transposeRaw, bendRaw, portamentoRate} = state;
  if ((noteFlags & 0x40) || followsTie || portamentoRate || bendRaw)
    return {reason:'Tie, portamento or bend pending'};
  const transpose = (transposeRaw << 24) >> 24;
  const key = 12 + octaveOffset(noteFlags) + noteCode - 1 + transpose + globalTranspose;
  if (key < 13 || key > 108) return {reason:'Outside preview pitch range'};

  const writes = [];
  const opm = createYm2151RegisterClient((_method, [register, value]) => {
    writes.push({register, value});
  });
  const {keyCode, keyFraction} = opmPitchFromSteps((key - 13) * 64);
  opm.setPitch(channel, keyCode, keyFraction);
  opm.keyOn(channel, keyMask);
  return {writes};
}
