// SPDX-License-Identifier: BSD-3-Clause
import {octaveOffset} from './encoding.js';
import {opmPitchFromSteps} from '../../js/soundchip_pitch.js';

export function fmBasePitch(state, globalTranspose, version, instrumentTranspose=0) {
  const transpose = (state.transposeRaw << 24) >> 24;
  const key = 12 + octaveOffset(state.noteFlags, state.fmOctave) + state.noteCode - 1 + transpose + globalTranspose;
  // Normalize the integer note before adding BEND. Drivers
  // truncate at different points (see VERIFICATION.md, FM pitch range).
  const index = key - 13;
  if (version === '3.50' || version === '4.25') {
    let note = (index + 1) & 255;
    const octave = version === '3.50' && instrumentTranspose < 0 ? 12 : -12;
    while (note >= 98) note = (note + octave) & 255;
    return (note - 1) * 64;
  }
  if (version === '2.00') return (Math.min(97, (index + 2) & 255) - 2) * 64;
  return index * 64;
}

export function fmTargetPitch(base, bend, version) {
  const units = base * 4 + bend;
  if (version === '5.00' || version === '5.02') {
    // Clamp the unsigned high byte after adding the signed bend.
    return (Math.min(95, ((units >> 8) + 1) & 255) - 1) * 256 + (units & 255);
  }
  // Magic Sword and SF2CE raise a negative bend below its lowest note by one octave.
  return ['3.50','4.25'].includes(version) && units < -256 ? units + 12 * 256 : units;
}

// The driver writes a full fractional byte. Only the top six KF bits affect pitch.
export function pitchWrites(channel, units, version) {
  // Raw KC bus values at the edges, specific to the observed programs.
  const note = Math.floor(units / 256);
  if (note === -1 && (version === '5.00' || version === '5.02')) return keyPair(channel,0,units);
  if (version === '2.00' && note >= -3 && note < 0)
    return keyPair(channel, [0x38,0x0f,0][note+3], units);
  if (version === '4.25' || version === '3.50') {
    if (note === -1) return keyPair(channel,0,units);
    if (note === 96) return keyPair(channel,version === '3.50' ? 0x3e : 0x3a,units);
  }
  if (units < 0 || units >= 96 * 256) return {reason:'Outside preview pitch range'};
  const {keyCode} = opmPitchFromSteps(units >> 2);
  return keyPair(channel,keyCode,units);
}

function keyPair(channel,keyCode,units) {
  return {writes:[{register:0x28+channel,value:keyCode},{register:0x30+channel,value:units & 255}]};
}

export function slideWrites(channel, slide, version) {
  const done = nextSlide(slide, version);
  const fmPreview = pitchWrites(channel,slide.current,version);
  return {fmPreview, done:done || !fmPreview.writes};
}

export function nextSlide(slide, version) {
  const candidate = slide.current + slide.step;
  // 1941 continues past a descending destination during the measured wait.
  const done = slide.step > 0 ? candidate >= slide.target :
    ['3.50','4.25'].includes(version) ? candidate < slide.target : version === '2.00' ? candidate < -512 : candidate <= slide.target;
  slide.current = done ? slide.target : candidate;
  return done;
}

export function previewFmNote(channel, state, target, followsTie, keyMask, previous, version) {
  const fixed = version === '5.00' || version === '5.02';
  const rate = fixed ? (2*state.portamentoRate)&255 : 2*state.portamentoRate;
  const glide = rate && previous !== undefined && previous !== target &&
    (!fixed || previous >= 0) &&
    (!(fixed || version === '3.50') || Math.floor(previous/256) !== Math.floor(target/256));
  const preview = pitchWrites(channel,glide ? previous : target,version);
  if (!preview.writes) return preview;
  if (fixed) preview.pitchUnits = glide ? previous : target;
  if (glide) preview.slide = {current:previous,target,step:Math.sign(target-previous)*rate};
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

// Integer fit to all 128 measured depth settings in both 5.x drivers.
// Return 1/256-semitone units. No driver data is needed at runtime.
export function vibratoDepth(value) {
  const i=value & 127;
  if (!i) return 0;
  if (i<18) return 12+Math.floor(((i-1)*4+2)/5);
  if (i<35) return 26+Math.floor(((i-18)*13+3)/8);
  if (i<50) return 56+Math.floor((i-35)*13/4);
  if (i<69) return 106+8*(i-50);
  if (i<117) return (260+16*((i-69)&15)) << ((i-69)>>4);
  return 2088+96*(i-117);
}

// Both 5.x drivers add vibrato to the current glide position before one KC/KF pair.
export class SoftwareVibrato {
  constructor(version) { this.version=version; }

  phase=0;
  flags=0;
  rate=0;
  depth=0;

  latch(row,tick) {
    switch (row.mnemonic) {
      case 'VIB_DEPTH': this.depth=vibratoDepth(row.bytes[1]); break;
      case 'VIB_RATE': this.rate=row.bytes[1]; break;
      case 'VIB_FLAGS': this.flags=(this.flags & 254) | row.bytes[1]; break;
      case 'NOTE': {
        this.slide=row.fmPreview?.slide && {...row.fmPreview.slide};
        this.base=row.fmPreview?.pitchUnits;
        if ((this.flags & 1) && !row.fmPreview?.legato) {
          this.phase=0;
          this.flags &= 63;
        }
        this.pc=row.pc;
        this.until=tick+row.durationTicks;
        break;
      }
      case 'REST': this.until=tick+row.durationTicks; break;
    }
  }

  step(channel) {
    const sum=this.phase+this.rate;
    this.phase=sum & 255;
    if (sum>255) this.flags=(this.flags+64)&255;
    const moving=!!this.slide;
    if (moving) {
      const done=nextSlide(this.slide,this.version);
      this.base=this.slide.current;
      if (done) this.slide=undefined;
    }
    if (this.base===undefined || !(moving || this.phase || this.depth)) return;
    const triangle=this.flags & 64 ? 255-this.phase : this.phase;
    const delta=(triangle*this.depth)>>8;
    return pitchWrites(channel,this.base+(this.flags & 128 ? -delta : delta),this.version);
  }
}
