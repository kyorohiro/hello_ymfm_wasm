// SPDX-License-Identifier: BSD-3-Clause
// Sonic 2 uses Z80 addresses. Sonic 1 analysis uses file offsets.
export const hex = (n, width = 2) => n.toString(16).toUpperCase().padStart(width, '0');
// Written pitch before track transposition. PSG has its own period table.
export const pitchClasses = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
export function noteName(op) {
  if(!Number.isInteger(op) || op<0x81 || op>0xdf) throw Error('Not a pitched event.');
  const index=op-0x81;
  return pitchClasses[index%12]+Math.floor(index/12);
}
const word = (b, i) => b[i] | b[i+1] << 8;
const signed = n => n > 127 ? n - 256 : n;

export function parseSong(bytes, name = '', address) {
  return parseHeader(bytes,name,address,false);
}

// Explicit opt-in: a .smp extension alone does not identify a driver.
export function parseSonic1(bytes) {
  return parseHeader(bytes,'',0,true);
}
export function reparse(song,bytes) {
  return song.profile==='sonic1' ? parseSonic1(bytes) : parseSong(bytes,'',song.base);
}
function parseHeader(bytes,name,address,sonic1) {
  const read = sonic1 ? (b,i)=>b[i]<<8 | b[i+1] : word;
  if (!(bytes instanceof Uint8Array) || bytes.length < 6 || bytes.length > 65536)
    throw Error(sonic1?'Invalid Sonic 1 SMP size.':'Expected a 6–65536 byte uncompressed SM2 file.');
  const [,, fm, psg, divider, tempo] = bytes;
  const start = 6 + 4 * fm + 6 * psg;
  if (fm > 7 || psg > 3 || fm + psg === 0 || start >= bytes.length)
    throw Error('Invalid Sonic '+(sonic1?1:2)+' music header or missing track data.');
  const tracks = [];
  for (let i = 0, p = 6; i < fm + psg; i++) {
    const tone = i >= fm;
    tracks.push({
      label: tone ? 'PSG' + (i - fm + 1) : i ? 'FM' + i : 'DAC',
      pc: read(bytes, p), transpose: signed(bytes[p+2]), volume: bytes[p+3],
      envelope: tone ? bytes[p+5] : null
    });
    p += tone ? 6 : 4;
  }
  const suffix = /\.([0-9a-f]{4})\.sm2$/i.exec(name);
  const base = address ?? (suffix ? parseInt(suffix[1], 16) : Math.min(...tracks.map(t => t.pc)) - start);
  if (!Number.isInteger(base) || base < 0 || base + bytes.length > 65536)
    throw Error('Invalid load address. Check the base or file format.');
  const voice = read(bytes,0);
  if (sonic1 && voice && (voice < start || voice > bytes.length))
    throw Error('Invalid Sonic 1 voice offset.');
  const end = sonic1 && voice ? voice : bytes.length;
  function offset(pc) {
    if (pc < base + start || pc >= base + end)
      throw Error('$' + hex(pc,4) + ' outside track data. Check the base or external references.');
    return pc - base;
  }
  for (const t of tracks) offset(t.pc);
  return {bytes, tracks, base, offset, divider, tempo, voice,
    ...(sonic1 ? {profile:'sonic1'} : {}),
    origin: sonic1 ? 'file' : address != null ? 'manual' : suffix ? 'filename' : 'estimated'};
}

// Total lengths include opcode. UI mnemonics are local to this analyzer.
export const flags = [
  ['PAN',2], ['DETUNE',2], ['COMM',2], ['RETURN',1],
  ['RESTORE',1], ['DIVIDER',2], ['FM VOL',2], ['HOLD',1],
  ['NOTE FILL',2], ['TRANSPOSE',2], ['TEMPO',2], ['ALL DIV',2],
  ['PSG VOL',2], ['UNUSED ED',2], ['UNUSED EE',1], ['VOICE',2],
  ['MOD',5], ['MOD ON',1], ['END',1], ['PSG NOISE',2],
  ['MOD OFF',1], ['PSG ENV',2], ['JUMP',3], ['LOOP',5],
  ['CALL',3], ['FM RR WRITE',1]
];

export function decode(song, pc, label) {
  if(song.regionAt) song=song.regionAt(pc);
  if(song.profile==='sonic3') throw Error('Use decodeSonic3 for Sonic 3.');
  const b = song.bytes, p = song.offset(pc), op = b[p];
  if (op >= 0xfa) throw Error('Unknown $' + hex(op) + ' at $' + hex(pc,4));
  const sonic1 = song.profile==='sonic1';
  let [name, size] = op >= 0xe0 ? flags[op-0xe0]
    : op < 128 ? ['DURATION',1]
    : [op === 128 ? 'REST' : label === 'DAC' ? 'DRUM' : 'NOTE', b[p+1] < 128 ? 2 : 1];
  if (sonic1 && op===0xed) [name,size]=['CLEAR PUSH',1];
  if (sonic1 && op===0xee) [name,size]=['STOP SPECIAL FM4',1];
  if (p + size > (sonic1 && song.voice || b.length)) throw Error('Truncated ' + name + ' at $' + hex(pc,4));
  const raw = b.slice(p,p+size);
  let detail = Array.from(raw.slice(1), x => '$' + hex(x)).join(' ');
  let target;
  if (op < 128) detail = op + ' · reuse event';
  else if (op < 224) detail = (name==='NOTE' ? noteName(op)+' ' : '') +
    (op === 128 ? '' : '$' + hex(op) + ' · ') +
    (size === 2 ? 'duration ' + raw[1] : 'reuse duration');
  else if (op === 0xf0) detail = 'wait ' + raw[1] + ' · speed ' + raw[2] +
    ' · delta ' + signed(raw[3]) + ' · steps ' + raw[4];
  else if (op >= 0xf6 && op <= 0xf8) {
    // 68000 displacement is signed, relative to its own low byte.
    const displacement = signed(raw[size-2])*256 + raw[size-1];
    target = sonic1 ? pc+size-1+displacement : word(raw,size-2);
    detail = (op === 0xf7 ? 'slot ' + raw[1] + ' × ' + (raw[2] || 256) + ' · ' : '') + '→ $' + hex(target,4);
  }
  return {pc, op, name, raw, detail, target, next: pc + size};
}

export function cursor(track) {
  return {label: track.label, pc: track.pc, loops: new Map(), stack: [], stopped: false};
}

// One control-flow instruction, without emulating driver ticks or playing audio.
export function step(song, state) {
  if (state.stopped) return;
  const row = decode(song, state.pc, state.label);
  let next = row.next;
  const {op, raw, target} = row;
  if (op === 0xf2 || op === 0xe4 || (op===0xee && song.profile==='sonic1')) {
    state.stopped = true;
    return row;
  }
  if (op === 0xe3) {
    if (!state.stack.length) throw Error('RETURN without CALL');
    next = state.stack.at(-1);
  }
  if (op === 0xf6 || op === 0xf8) next = target;
  if (op === 0xf8 && state.stack.length >= 32) throw Error('Analyzer call depth limit');
  if (op === 0xf7) {
    const count = ((state.loops.get(raw[1]) || raw[2]) - 1) & 255;
    if (count) next = target;
    song.offset(next);
    state.loops.set(raw[1], count);
  }
  song.offset(next);
  if (op === 0xe3) state.stack.pop();
  if (op === 0xf8) state.stack.push(row.next);
  state.pc = next;
  return row;
}
