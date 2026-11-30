import {extractWonderSwanNotes} from './wonderswan_notes.js?v=pokey-vgm-1';
import {extractMsxNotes} from './msx_notes.js?v=pokey-vgm-1';
import {extractYmf278bFmNotes, extractOpl3Notes} from './ymf262_notes.js?v=pokey-vgm-1';
import {extractHuc6280Notes} from './huc6280_notes.js?v=pokey-vgm-1';
import {isOpl, extractOplNotes} from './opl_notes.js?v=pokey-vgm-1';
import {extractNesNotes} from './nes_notes.js?v=pokey-vgm-1';
import { extractOpmNotes } from './opm_notes.js?v=pokey-vgm-1';
import { extractToneNotes } from './tone_notes.js?v=pokey-vgm-1';
import { extractOpllNotes } from './ym2413_notes.js?v=pokey-vgm-1';
import { extractGameboyNotes } from './gameboy_notes.js?v=pokey-vgm-1';
import { Ym2612VGM } from '../js/ym2612vgm.js?v=pokey-vgm-1';
import { extractOpnNotes, midiChipKind } from './vgm_notes.js?v=pokey-vgm-1';

const PPQN = 960;
const utf8 = text => new TextEncoder().encode(text);
const be16 = n => [n >>> 8 & 255, n & 255];
const be32 = n => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255];
function vlq(n) {
  if (!Number.isSafeInteger(n) || n < 0 || n > 0x0fffffff) throw new RangeError('MIDI delta time is out of range');
  const bytes = [n & 127];
  while ((n = Math.floor(n / 128))) bytes.unshift((n & 127) | 128);
  return bytes;
}
function meta(type, data) { return [255, type, ...vlq(data.length), ...data]; }
function textMeta(type, text) { return meta(type, utf8(text)); }
function track(events, end) {
  events.sort((a,b) => a.tick - b.tick || a.order - b.order);
  const data = []; let cursor = 0;
  for (const event of events) {
    for (const byte of vlq(event.tick - cursor)) data.push(byte);
    for (const byte of event.bytes) data.push(byte);
    cursor = event.tick;
  }
  data.push(...vlq(Math.max(cursor, end) - cursor), 255, 47, 0);
  return concat([utf8('MTrk'), new Uint8Array(be32(data.length)), new Uint8Array(data)]);
}
function concat(parts) {
  const out = new Uint8Array(parts.reduce((n,p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

function midiTempo(bpm) {
  const tempo = Math.round(60000000 / bpm);
  if (!Number.isFinite(bpm) || bpm <= 0 || tempo < 1 || tempo > 0xffffff) {
    throw new RangeError('BPM must fit the MIDI tempo range (approximately 3.58–60000000)');
  }
  return tempo;
}

/** SMF type 1. Tempo is manual; tick rounding is not musical quantization. */
export function exportAnalysisMidi(source, { bpm = 120, fileName = 'VGM' } = {}) {
  const tempo = midiTempo(bpm);
  const parserHeader = new Ym2612VGM(source).header;
  const chipKind = midiChipKind(parserHeader) === 'msx' ? 'msx' : parserHeader.ym2151Clock & 0x3fffffff ? 'ym2151' : midiChipKind(parserHeader);
  if (!chipKind) throw new Error('MIDI requires YM2151 / YM2612 / YM2203 / YM2608 / YM2610 / AY-3-8910 / YM2413 / YM3526 / YM3812 / Y8950 / YMF262 / YMF278B / PSG or NES APU / HuC6280 / WonderSwan / Game Boy DMG');
  const fm = chipKind === 'msx' ? extractMsxNotes(source) : chipKind === 'ymf262' ? extractOpl3Notes(source) : chipKind === 'ymf278b' ? extractYmf278bFmNotes(source) : isOpl(chipKind) ? extractOplNotes(source) : chipKind === 'ym2151' ? extractOpmNotes(source) : chipKind === 'psg' || chipKind === 'ay8910' || chipKind === 'ym2413' || chipKind === 'wonderswan' || chipKind === 'huc6280' || chipKind === 'nes' || chipKind === 'gameboy' ? {channels:[],warnings:new Map()} : extractOpnNotes(source);
  const tones = chipKind === 'msx' ? {channels:[],warnings:new Map(),time:0} : chipKind === 'wonderswan' ? extractWonderSwanNotes(source) : chipKind === 'huc6280' ? extractHuc6280Notes(source) : chipKind === 'nes' ? extractNesNotes(source) : chipKind === 'gameboy' ? extractGameboyNotes(source) : extractToneNotes(source, chipKind);
  const opll = chipKind !== 'msx' && (parserHeader.ym2413Clock & 0x3fffffff) ? extractOpllNotes(source) : {channels:[],warnings:new Map(),time:0};
  const channels = [...fm.channels, ...tones.channels, ...opll.channels];
  const time = Math.max(fm.time ?? 0, tones.time, opll.time);
  const chipName = chipKind === 'ym2610' && (parserHeader.ym2610Clock & 0x80000000) ? 'YM2610B' : chipKind === 'wonderswan' ? 'WonderSwan' : chipKind === 'huc6280' ? 'HuC6280' : chipKind === 'gameboy' ? 'Game Boy DMG' : chipKind.toUpperCase();
  const extractionWarnings = new Map([...(fm.warnings ?? []), ...tones.warnings, ...opll.warnings]);
  if (['ym2203','ym2608','ym2610'].includes(chipKind)) extractionWarnings.delete('SSG writes omitted');
  if (parserHeader.psgClock & 0x3fffffff) extractionWarnings.delete('PSG writes omitted');
  const warnings = chipKind === 'wonderswan' ? [
    'WonderSwan wavetable base pitches; CH3 sweep uses pitch bend. CH2 voice PCM, CH4 noise and original timbres are not reproduced.',
    'Pitch changes become Pitch Bend. Velocity is fixed at 100.',
  ] : chipKind === 'huc6280' ? [
    'HuC6280 wavetable base pitches; PCM/DDA, noise, LFO CH1/CH2 intervals and original timbres are not reproduced.',
    'Pitch changes become Pitch Bend. Velocity is fixed at 100.',
  ] : ['FM and SSG/PSG tone notes; PCM, noise and original timbres are not reproduced.',
    'Pitch changes become Pitch Bend. Chip LFO and SSG envelope phase are not synthesized. Velocity is fixed at 100.'];
  if (chipKind === 'ym2151') warnings.push('YM2151 base KC/KF pitch only: DT/MUL and audible release are not reproduced; CH8 noise, partial key masks and CSM intervals are omitted.');
  for (const [message, entry] of extractionWarnings) warnings.push(`${message} (${entry.count})`);
  if (parserHeader.loopOffset) warnings.push('VGM loop is not expanded; one pass is exported.');
  return writeNoteMidi({channels,time,chipKind,chipName,warnings},{tempo,fileName,foldOnset:true});
}

/** Export precomputed monophonic channel notes. start/end/time use 44,100-Hz
 * analysis ticks, not SPC CPU clocks or output-device frames. Fractional MIDI
 * pitches remain pitch bends; no beat-grid quantization or timbre reconstruction
 * is performed. Distinct key IDs retain their note-on/off boundaries.
 */
export function exportNoteAnalysisMidi(analysis, {bpm = 120, fileName = 'analysis'} = {}) {
  const tempo = midiTempo(bpm);
  if (!analysis || !Number.isFinite(analysis.time) || analysis.time < 0
    || !Array.isArray(analysis.channels) || !analysis.channels.length || analysis.channels.length > 256
    || typeof analysis.chipKind !== 'string' || !analysis.chipKind
    || typeof analysis.chipName !== 'string' || !analysis.chipName
    || (analysis.displayRate !== undefined && analysis.displayRate !== 44100)
    || !Array.isArray(analysis.warnings) || analysis.warnings.length > 4096
    || analysis.warnings.some(w => typeof w !== 'string' || w.length > 65536)) {
    throw new TypeError('Invalid MIDI note analysis; expected 44,100-Hz intervals and text warnings');
  }
  let count = 0;
  for (const channel of analysis.channels) {
    if (!channel || !Array.isArray(channel.notes) || channel.notes.length > 1000000
      || (channel.name !== undefined && (typeof channel.name !== 'string' || channel.name.length > 65536))) {
      throw new TypeError('Invalid MIDI analysis channel');
    }
    count += channel.notes.length;
    if (count > 1000000) throw new RangeError('MIDI note analysis exceeds 1,000,000 intervals');
    let previousEnd = 0;
    for (const note of channel.notes) {
      if (!note || !Number.isFinite(note.start) || !Number.isFinite(note.end)
        || note.start < previousEnd || note.end < note.start || note.end > analysis.time
        || (note.midi !== null && !Number.isFinite(note.midi))
        || !['number','string'].includes(typeof note.key)
        || (typeof note.key === 'number' && !Number.isFinite(note.key))) {
        throw new TypeError('Invalid or overlapping MIDI note intervals');
      }
      previousEnd = note.end;
    }
  }
  const warnings = [...analysis.warnings];
  if (analysis.chipKind === 'snes') warnings.unshift(
    'SNES BRR base-pitch notes from the analyzed interval only; original BRR timbres, noise, pitch modulation, envelope progression and audible release are not reproduced.',
    'Pitch changes become Pitch Bend. Program is fixed at 0 and velocity at 100. Inferred initial notes start at the capture origin; the final held note ends at the analyzed endpoint.',
  );
  return writeNoteMidi({...analysis,warnings},{tempo,fileName,foldOnset:false});
}

function writeNoteMidi({channels,time,chipKind,chipName,warnings},{tempo,fileName,foldOnset}) {
  // Do not mutate the caller's analysis when output-specific notices are added.
  warnings = [...warnings];
  if (channels.length > 15) warnings.push('Uses MIDI Port meta events to keep independent pitches on more than 15 melodic channels; playback requires multi-port MIDI support.');
  const tick = sample => Math.round(sample * 1000000 * PPQN / (44100 * tempo));
  let noteCount = 0, skippedNotes = 0, bendCount = 0;
  const bendRanges = [];
  const tracks = channels.map((channel, index) => {
    // Each port has 15 melodic channels; reserve channel 10 for percussion.
    const slot = index % 15, midiChannel = slot >= 9 ? slot + 1 : slot;
    const notes = [];
    for (let i = 0; i < channel.notes.length; i++) {
      let n = channel.notes[i];
      const next = channel.notes[i + 1];
      // Only the first pitch commit following a fresh full KEY ON is folded
      // into the onset. Preserve its KEY time and all subsequent bends.
      if (foldOnset && n.freshOnset && n.endReason === "pitch" &&
          n.end - n.start >= 0 && n.end - n.start <= 8 &&
          next?.key === n.key && next.start === n.end &&
          Number.isFinite(next.midi) && next.midi !== null) {
        n = { ...next, start: n.start };
        i++;
      }
      if (n.end <= n.start) continue;
      // CH3 can sweep past MIDI key 127 while the same key is held. Anchor
      // its note to a legal key and retain the full pitch in the bend points.
      let pitch = n.midi === null ? null : Math.round(n.midi);
      if (((chipKind === 'wonderswan' && index === 2) || chipKind === 'vsu') && Number.isFinite(pitch))
        pitch = Math.max(0, Math.min(127, pitch));
      if (pitch === null || !Number.isFinite(pitch) || pitch < 0 || pitch > 127) { skippedNotes++; continue; }
      const previous = notes.at(-1);
      // The extractor splits pitches for MML; restore each continuous KEY interval for MIDI.
      if (previous && previous.key === n.key && previous.end === n.start) {
        previous.end = n.end;
        previous.pitches.push({ sample: n.start, midi: n.midi });
      } else notes.push({ ...n, pitch, pitches: [{ sample: n.start, midi: n.midi }] });
    }
    let excursion = 0;
    for (const n of notes) for (const point of n.pitches) excursion = Math.max(excursion, Math.abs(point.midi - n.pitch));
    // Positive MIDI bend ends at 8191, negative at -8192. Leave room at both ends.
    const requiredRange = Math.max(2, Math.ceil(excursion * 8192 / 8191));
    const range = Math.min(127, requiredRange);
    bendRanges.push(range);
    if (requiredRange > 127) warnings.push(`${chipName} CH${index+1}: pitch bend exceeds 127 semitones and is clipped.`);
    const bend = delta => Math.max(0, Math.min(16383, Math.round(8192 + delta * 8192 / range)));
    const bendBytes = value => [0xe0 | midiChannel, value & 127, value >>> 7];
    const events = [
      { tick: 0, order: -2, bytes: textMeta(3, channel.name ?? `${chipName} CH${index+1}`) },
      { tick: 0, order: -1, bytes: [0xc0 | midiChannel, 0] },
    ];
    if (channels.length > 15) events.push({tick:0,order:-3,bytes:meta(0x21,[Math.floor(index/15)])});
    // RPN 0: Pitch Bend Sensitivity, followed by RPN null to finish data entry.
    for (const [controller, value] of [[101,0],[100,0],[6,range],[38,0],[101,127],[100,127]]) {
      events.push({ tick: 0, order: -1, bytes: [0xb0 | midiChannel, controller, value] });
    }
    events.push({ tick: 0, order: -1, bytes: bendBytes(8192) });
    for (const n of notes) {
      const start = tick(n.start), end = tick(n.end);
      if (end <= start) { skippedNotes++; continue; }
      // Several writes may round to one MIDI tick; only the last pitch at that tick matters.
      const points = new Map();
      for (const point of n.pitches) {
        const at = tick(point.sample);
        if (at < end) points.set(at, bend(point.midi - n.pitch));
      }
      let previousBend = null;
      for (const [at, value] of points) {
        if (value === previousBend) continue;
        events.push({tick:at,order:1,bytes:bendBytes(value)});
        previousBend = value;
        bendCount++;
      }
      events.push({tick:start,order:2,bytes:[0x90 | midiChannel,n.pitch,100]},
        {tick:end,order:0,bytes:[0x80 | midiChannel,n.pitch,0]});
      noteCount++;
    }
    events.push({tick:tick(time),order:3,bytes:bendBytes(8192)});
    return track(events, tick(time));
  });
  if (!noteCount) throw new Error(`No convertible ${chipName} FM / tone notes found`);
  if (skippedNotes) warnings.push(`${skippedNotes} unknown, out-of-range or sub-tick note intervals omitted.`);
  const conductor = track([
    {tick:0,order:0,bytes:textMeta(3,String(fileName).replace(/[\r\n]/g,' '))},
    {tick:0,order:1,bytes:meta(0x51,[tempo >>> 16 & 255,tempo >>> 8 & 255,tempo & 255])},
    {tick:0,order:2,bytes:textMeta(1,'Manual tempo; original timing retained without grid quantization.')},
    ...warnings.map(message=>({tick:0,order:3,bytes:textMeta(1,message)})),
  ],tick(time));
  const header = new Uint8Array([...utf8('MThd'), ...be32(6), ...be16(1), ...be16(tracks.length + 1), ...be16(PPQN)]);
  return { chipKind, chipName, bytes: concat([header,conductor,...tracks]), noteCount, skippedNotes, bendCount, bendRanges, warnings, ppqn:PPQN, tempo };
}
