// SPDX-License-Identifier: BSD-3-Clause
import {octaveOffset} from './encoding.js';
import {opmPitchFromSteps} from '../../js/soundchip_pitch.js';

export function fmBasePitch(state, globalTranspose) {
  const transpose = (state.transposeRaw << 24) >> 24;
  const key = 12 + octaveOffset(state.noteFlags, state.fmOctave) + state.noteCode - 1 + transpose + globalTranspose;
  return (key - 13) * 64;
}

// The driver writes a full fractional byte. Only the top six KF bits affect pitch.
export function pitchWrites(channel, units) {
  if (units < 0 || units >= 96 * 256) return {reason:'Outside preview pitch range'};
  const {keyCode} = opmPitchFromSteps(units >> 2);
  return {writes:[{register:0x28+channel,value:keyCode},{register:0x30+channel,value:units & 255}]};
}

export function nextSlide(slide, version) {
  const candidate = slide.current + slide.step;
  // 1941 continues past a descending destination during the measured wait.
  const done = slide.step > 0 ? candidate >= slide.target :
    version === '4.25' && candidate < slide.target;
  slide.current = done ? slide.target : candidate;
  return done;
}

export function previewFmNote(channel, state, target, followsTie, keyMask, modeled, previous) {
  if (!modeled) {
    const skipped = [];
    if (state.noteFlags & 0x40) skipped.push('Tie enabled');
    else if (followsTie) skipped.push('Note follows a tie');
    if (state.portamentoRate) skipped.push('Portamento '+state.portamentoRate);
    if (state.bendRaw) skipped.push('Bend requires 2.00 or 4.25');
    if (skipped.length) return {reason:skipped.join(' · ')+' · skipped in audition'};
  }
  const glide = state.portamentoRate && previous !== undefined && previous !== target;
  const preview = pitchWrites(channel,glide ? previous : target);
  if (!preview.writes) return preview;
  if (glide) preview.slide = {current:previous,target,step:Math.sign(target-previous)*2*state.portamentoRate};
  if (followsTie) preview.legato = true;
  else preview.writes.push({register:8,value:channel | (keyMask << 3)});
  return preview;
}

// Fixed TEMPO only. Each driver update advances tempo/256 logical ticks.
// Keep the second boundary even when a short note crosses it in one update.
export function fmGateWindow(start, duration, factor, tempo) {
  if (!Number.isSafeInteger(start) || start < 0 || !Number.isInteger(duration) || duration < 0 ||
      !Number.isInteger(factor) || factor < 0 || factor > 255 ||
      !Number.isInteger(tempo) || tempo <= 0 || tempo > 65535)
    throw RangeError('Expected nonnegative ticks, a gate byte and a positive 16-bit tempo');
  const attack = Math.ceil(start * 256 / tempo);
  const late = attack * tempo - start * 256;
  const wait = Math.max(0,duration - Math.floor(late / 256));
  const gate = Math.floor(wait * factor / 256) - (late % 256) / 256;
  const first = attack + Math.max(1,Math.ceil(gate * 256 / tempo));
  return {attack, first, last:attack + Math.ceil((gate+1) * 256 / tempo)};
}
