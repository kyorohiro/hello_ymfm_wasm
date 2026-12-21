// SPDX-License-Identifier: BSD-3-Clause
import {decodeMapped,fallthrough} from './disassembler.js';
import {usesRelativeBranches} from './encoding.js';

// Logical score ticks, derived from the duration tables documented in OPCODES.md.
function durationTicks(selector, table) {
  if (table === 2) return selector === 1 || selector === 7 ? 0 : 9 << (selector - 2);
  return (table === 0 ? 2 : 3) << (selector - 1);
}

// Operand latches for inspection. Hardware side effects are a separate stage.
const parameters = new Map([
  [0x06, 'gateFactor'], [0x07, 'volume'], [0x08, 'instrument'],
  [0x0a, 'globalTransposeRaw'], [0x0b, 'transposeRaw'], [0x0c, 'bendRaw'],
  [0x0d, 'portamentoRate'], [0x18, 'pan'], [0x1a, 'masterVolume']
]);

export class Cps1Track {
  #input;
  #base;
  #entry;
  #relative;
  #version;
  #state;
  #oki;
  #okiDriver;

  constructor(input, {version, base = 0, entry = base, slot = 'FM1'} = {}) {
    if (!(input instanceof Uint8Array)) throw TypeError('Expected track bytes');
    if (!Number.isInteger(base) || base < 0 || base > 65535 || base + input.length > 65536)
      throw RangeError('Track slice must fit in the 16-bit address space');
    if (!Number.isInteger(entry) || entry < base ||
        (entry !== base && entry >= base + input.length))
      throw RangeError('Track entry outside supplied bytes');
    this.#entry = entry;
    this.#oki = slot.startsWith('OKI');
    this.#okiDriver = this.#oki && ['2.00','3.50','4.25'].includes(version);
    this.#version = version;
    this.#relative = usesRelativeBranches(version);
    this.#base = base;
    this.#input = new Uint8Array(input);
    this.reset();
  }

  reset() {
    this.#state = {
      ...(!this.#oki && ['2.00','3.50','4.25'].includes(this.#version) && {fmOctave:0}),
      ...(this.#relative && {vibratoIndex:null,vibratoRate:null,vibratoFlags:0}),
      pc: this.#entry, tick: 0, wait: 0, gate: 0, noteFlags: 0,
      gateFactor: this.#oki ? null : 0,
      ...(this.#okiDriver && {okiOctave:null,okiPan:0}),
      noteCode: null, loops: [null, null, null, null], ended: false,
      tempoRaw: null, instrument: null, volume: null, pan: null,
      globalTransposeRaw: null, transposeRaw: null, bendRaw: null,
      portamentoRate: null, masterVolume: null, tlBias: ['3.50','4.25'].includes(this.#version) && !this.#oki ? 127 : null
    };
  }

  get tiePending() { return !!(this.#state.noteFlags&0xc0); }
  get wait() { return this.#state.wait; }

  get gate() { return this.#state.gate; }

  get ended() { return this.#state.ended; }

  get ready() { return !this.ended && this.#state.wait === 0; }

  getState() {
    const state = structuredClone(this.#state);
    if (this.#oki) state.okiTiePending = !!(state.noteFlags & 0x80);
    return state;
  }

  // Advance one elapsed score tick while waiting. Do not fetch a new instruction.
  advanceTick() {
    const state = this.#state;
    if (!state.wait || state.ended) return false;
    state.tick++;
    state.wait--;
    if (state.gate > 0) state.gate--;
    return true;
  }

  stepInstruction() {
    const state = this.#state;
    if (!this.ready) return null;
    const offset = state.pc - this.#base;
    const fault = message => Error('CPS1 ' + this.#version + ' at $' +
      state.pc.toString(16).padStart(4, '0') + ': ' + message);
    if (offset < 0 || offset >= this.#input.length) throw fault('PC outside track slice');
    const row = decodeMapped(this.#input, offset, this.#base, this.#relative, this.#version);
    if (row.status !== 'decoded') throw fault(row.status + ' instruction: ' + row.operands.join(', '));
    const [op, value] = row.bytes;
    let next = fallthrough(this.#version,row);
    if (op >= 0x20) {
      // Capture the lookup before consuming the one-shot override.
      row.durationTable = state.noteFlags & 0x10 ? 2 : state.noteFlags & 0x20 ? 0 : 1;
      row.durationTicks = durationTicks(op >> 5, row.durationTable);
      state.wait = row.durationTicks;
      state.noteFlags &= ~0x10;
      state.noteCode = (op & 31) || null;
      if (!this.#oki) state.gate = state.noteCode === null ? 0 : (state.wait * state.gateFactor) >> 8;
      if (this.#relative) {
        if (state.noteCode !== null) {
          if (!this.#oki) row.fmTiePending = !!(state.noteFlags & 0x80);
          else if (state.noteFlags & 128) row.okiPreview={tied:true,reason:'Tie · no sample retrigger'};
          state.noteFlags = (state.noteFlags & 127) | ((state.noteFlags & 64) << 1);
          state.gate = this.#oki || (state.noteFlags & 64) ? 0 : Math.ceil(state.wait * state.gateFactor / 256);
        }
      } else if (this.#okiDriver || state.fmOctave !== undefined) {
        // Both track types use bit 0 for rest and bit 7 to suppress the next attack.
        // Only 1941 OKI consumes bit 6 on NOTE.
        if (state.noteCode === null) state.noteFlags |= 1;
        else {
          if (this.#okiDriver && (state.noteFlags & 0x80)) row.okiPreview = {tied:true,reason:'Tie · no sample retrigger'};
          // LOOP_BREAK or NOTE_STATE may set bit 7 even after an untied note.
          if (!this.#oki) row.fmTiePending = !!(state.noteFlags & 0x80);
          const nextTie = (state.noteFlags & 0x40) << 1;
          state.noteFlags = (state.noteFlags & (this.#okiDriver && this.#version === '2.00' ? 0x3e : 0x7e)) | nextTie;
        }
      }
    } else if (state.fmOctave !== undefined && op === 9) {
      state.fmOctave = value;
    } else if (this.#okiDriver && op === 9) {
      if (this.#version === '2.00') state.okiOctave = value;
    } else if (this.#okiDriver && this.#version === '4.25' && [3,6,11,12,13].includes(op)) {
      // Operand consumed without the corresponding FM latch.
    } else if (this.#okiDriver && this.#version === '2.00' && op === 0x18) {
      state.pan = value;
      state.okiPan = (state.okiPan & 63) | value;
    } else if (op <= 0x03) {
      if (op === 2) state.noteFlags |= 0x10;
      else state.noteFlags ^= [0x20, 0x40, 0, 8][op];
    } else if (op === 4 || op === 9) {
      state.noteFlags = (state.noteFlags & (op === 4 ? 0x97 : 0xf8)) | value;
    } else if (op === 5) {
      state.tempoRaw = value * 256 + row.bytes[2];
    } else if (row.mnemonic === 'TL_BIAS') {
      if (!this.#oki || this.#version==='3.50') state.tlBias = value;
    } else if (op===0x1b) {
      // Doubling the operand in A wraps. Store the index, not ROM data.
      state.vibratoIndex = value & 127;
    } else if (op===0x1d) {
      state.vibratoRate = value;
    } else if (op===0x1e) {
      state.vibratoFlags = (state.vibratoFlags & 0xfe) | value;
    } else if (row.mnemonic.startsWith('SKIP_') ||
               (op===0x18 && (this.#relative || this.#version==='3.50'))) {
      // Advance past the operand without updating a parameter.
    } else if (parameters.has(op)) {
      state[parameters.get(op)] = value;
    } else if (op >= 0x0e && op <= 0x11) {
      const slot = op - 0x0e;
      const loop = state.loops[slot];
      // The two measured drivers share four RAM bytes across all loop PCs.
      if (this.#version === '2.00' || this.#version === '4.25') {
        const current = loop?.counter ?? 0;
        const up = this.#version === '2.00';
        const take = up ? current !== value : current !== 1;
        const counter = up ? (take ? (current + 1) & 255 : 0)
          : (current ? current - 1 : value);
        const remaining = up ? (value - current) & 255 : counter;
        state.loops[slot] = counter ? {pc: state.pc, counter, remaining} : null;
        if (take) next = row.target;
        else row.fetchCount = 2;
      } else {
        if (loop && loop.pc !== state.pc) throw fault('Loop slot already in use: ' + slot);
        const remaining = loop ? loop.remaining - 1 : value;
        state.loops[slot] = remaining ? {pc: state.pc, remaining} : null;
        if (remaining) next = row.target;
      }
    } else if (op >= 0x12 && op <= 0x15) {
      const slot = op - 0x12;
      const loop = state.loops[slot];
      if ((loop?.counter ?? loop?.remaining) === 1) {
        state.loops[slot] = null;
        state.noteFlags = (state.noteFlags & 0x97) | value;
        next = row.target;
      } else if (this.#version==='2.00' || this.#version==='4.25') row.fetchCount=2;
    } else if (op === 0x16) {
      next = row.target;
    } else if (op === 0x17) {
      state.ended = true;
    } else {
      throw fault('Unsupported instruction ' + row.mnemonic);
    }
    state.pc = next;
    return row;
  }
}
