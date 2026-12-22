// SPDX-License-Identifier: BSD-3-Clause
import {durationTable,octaveOffset} from './encoding.js';

const signed = byte => byte == null ? null : (byte << 24) >> 24;

// The raw operands belong to this track. The FM pitch calculation also reads
// a shared transpose which may have been set on a different track.
export function trackFields(track, globalTranspose) {
  const flags = track?.noteFlags;
  const oki = track?.okiOctave !== undefined;
  const bit = mask => !track ? null : flags & mask ? 'On' : 'Off';
  return {
    'Instrument': track?.instrument,
    'Octave': oki ? track.okiOctave : track && (track.fmOctave ?? (flags & 7)),
    'Octave +2': bit(8),
    'Octave offset': oki ? null : track && octaveOffset(flags, track.fmOctave),
    'Tie': track?.okiTiePending ? (flags & 64 ? 'On · hold' : 'Off · hold') : bit(0x40),
    'Duration table': track && (flags & 0x20 ? 0 : 1),
    'Next table': track && (flags & 0x10 ? durationTable(flags, 'vibratoIndex' in track) : 'Off'),
    'Gate factor': track?.gateFactor,
    'Transpose': signed(track?.transposeRaw),
    'Global cmd': signed(track?.globalTransposeRaw),
    'Global FM': track && globalTranspose,
    'Bend raw': track?.bendRaw,
    'Portamento': track?.portamentoRate,
    'Volume': track?.volume,
    'Pan cmd': track?.pan,
    'TL bias': track?.tlBias,
    ...(track?.vibratoIndex!==undefined && {
      'Vibrato index':track.vibratoIndex,'Vibrato rate':track.vibratoRate,'Vibrato flags':track.vibratoFlags
    }),
    'Master cmd': track?.masterVolume
  };
}

// Explain only the browser audition path. A calculated preview may be filtered
// by dispatch(), and sending a command does not guarantee audible output.
export function explainEvent(item, result, version, driverSlots=false) {
  const {mnemonic:op, slot, fmPreview:fm, okiPreview:oki} = item;
  if (result.writes.length || result.commands.length) {
    if (op === 'PAN' && slot.startsWith('OKI')) return '1941 · FM'+slot.slice(3)+' pitch';
    if (op === 'INSTR' && !result.patch) return 'Missing instrument · Key Off only';
    if (fm?.needsVolume) return 'Initial VOL 0 · set VOL 127 before NOTE';
    if (op === 'NOTE' && fm?.legato) return 'Tie · pitch updated without Key On';
    if (op === 'NOTE' && fm && !result.writes.some(w=>w.register===8 && (w.value & 0x78)))
      return 'No operators enabled';
    return '';
  }
  if (result.fadeSkipped) return 'Fade reduced OKI level to zero · note skipped';
  if (result.volumeSkipped) return 'VOL / MASTER_VOL outside OKI range · note skipped';
  if (op==='MASTER_VOL' && version?.startsWith('5.')) return driverSlots ? 'Shared gain stored for next FM and OKI notes' : 'Shared gain stored for next FM notes';
  if (version==='3.50' && op==='MASTER_VOL') return (item.priority ? 'Effect '+item.priority : 'BGM')
    +' · next FM carrier attenuation +'+Math.min(127,item.fmMasterAttenuation);
  if (version === '4.25' && op === 'MASTER_VOL') return driverSlots
    ? 'Shared level stored for next FM and OKI notes' : 'Shared level stored for next FM notes';
  if (driverSlots && version==='3.50' && op==='VOL' && slot.startsWith('OKI')) return 'Level stored for next OKI note';
  if (driverSlots && version.startsWith('5.') && slot.startsWith('OKI')) {
    if(op==='INSTR')return 'Phrase selected by octave and note';
    if(op==='TOGGLE_TIE')return 'Tie suppresses the next trigger across rests';
    if(['TRANSPOSE','BEND','PORTAMENTO','GATE'].includes(op))return 'No OKI pitch or timed stop';
  }
  if (driverSlots && op === 'VOL' && slot.startsWith('OKI')) return 'Track level stored for next OKI note';
  if (result.blocked) return 'Effect owns this OKI voice · note skipped';
  if (fm?.reason || oki?.reason) return fm?.reason ?? oki.reason;
  if (fm?.writes) return 'Preview only · no active FM patch. Set a valid INSTR';
  if (oki?.phrase!=null) return 'Phrase '+oki.phrase+' · Empty in selected sample bank';
  if (op === 'MASTER_VOL') return 'State only · master gain not implemented in audition';
  if (op === 'PAN' && ['3.50','5.00','5.02'].includes(version)) return 'PAN operand skipped by driver';
  if (op === 'TL_BIAS' && version==='3.50' && slot.startsWith('OKI')) return 'State only · level bias stored';
  if (op?.startsWith('VIB_')) return slot.startsWith('FM')
    ? 'Software vibrato · KC/KF during FM waits' : 'No pitch modulation on OKI';
  if (op === 'TL_BIAS') return slot.startsWith('OKI') ? 'Operand skipped on OKI' : 'Operator level bias stored for next FM NOTE';
  if (op?.startsWith('SKIP_')) return 'One byte consumed · no sound change observed';
  if (op === 'REST') return 'Wait · no trigger';
  if (['END','LOOP','LOOP_BREAK','GOTO'].includes(op)) return 'Track control';
  if (op === 'TEMPO') return 'Timing only';
  if (slot.startsWith('OKI')) {
    if (version === '2.00' || version === '4.25') {
      if (op === 'GLOBAL_TRANSPOSE') return 'Shared FM transpose · OKI phrase unchanged';
      if (op === 'TOGGLE_TIE') return version === '2.00' ? 'One-shot tie · pending tie survives REST' : 'Persistent tie · pending tie survives REST';
      if (['GATE','OCTAVE','TOGGLE_OCTAVE','BEND','TRANSPOSE','PORTAMENTO','PAN'].includes(op))
        return version === '4.25' ? 'SF2CE · skipped on OKI' :
          op === 'GATE' ? 'Stored · no timed OKI stop' : 'Stored · OKI phrase and rate unchanged';
    }
    if (op === 'INSTR' && !version.startsWith('5.')) return 'State · phrase selected on NOTE';
    if (op === 'VOL') return 'State only · audition uses the Attenuation control';
    return 'State only · no MSM6295 command';
  }
  if (op === 'INSTR') return 'No audition instrument for this INSTR';
  if (op === 'PORTAMENTO') {
    const step = version.startsWith('5.') ? (2*item.bytes[1])&255 : 2*item.bytes[1];
    return step ? 'Glide step · '+step+'/256 semitone per update' : 'Glide disabled';
  }
  if (op === 'BEND') return 'Bend stored for next NOTE';
  if (op === 'PAN' || op === 'VOL')
    return ['2.00','3.50','4.25'].includes(version) ? 'State · waiting for a valid INSTR' : 'State only · FM audition of '+op+' requires 4.25';
  return 'State · no immediate write';
}
