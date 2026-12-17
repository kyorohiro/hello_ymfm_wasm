// SPDX-License-Identifier: BSD-3-Clause
import {octaveOffset} from './encoding.js';
import {opmPitchFromSteps} from '../../js/soundchip_pitch.js';

export function fmBasePitch(state, globalTranspose) {
  const transpose = (state.transposeRaw << 24) >> 24;
  const key = 12 + octaveOffset(state.noteFlags) + state.noteCode - 1 + transpose + globalTranspose;
  return (key - 13) * 64;
}

// V4.25 audition interprets bits 7..2 as a signed six-bit KF offset.
export function previewFmPitch(channel, basePitch, bendRaw) {
  const pitch = basePitch + ((bendRaw << 24) >> 26);
  if (pitch < 0 || pitch >= 96 * 64) return {reason:'Outside preview pitch range'};
  const {keyCode,keyFraction} = opmPitchFromSteps(pitch);
  return {writes:[{register:0x28+channel,value:keyCode},{register:0x30+channel,value:keyFraction<<2}]};
}

export function previewFmNote(channel, state, globalTranspose, followsTie, keyMask = 15, allowBend = false) {
  const skipped = [];
  if (state.noteFlags & 0x40) skipped.push('Tie enabled');
  else if (followsTie) skipped.push('Note follows a tie');
  if (state.portamentoRate) skipped.push('Portamento '+state.portamentoRate);
  if (!allowBend && state.bendRaw) skipped.push('Bend requires 4.25');
  if (skipped.length) return {reason:skipped.join(' · ')+' · skipped in audition'};
  const preview = previewFmPitch(channel, fmBasePitch(state, globalTranspose), state.bendRaw);
  preview.writes?.push({register:8,value:channel | (keyMask << 3)});
  return preview;
}
