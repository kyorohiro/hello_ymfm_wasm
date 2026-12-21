// SPDX-License-Identifier: BSD-3-Clause
import {lateControls, controls, settings, supportsCommand, usesRelativeBranches} from './encoding.js';

import {slotOrder, songHeaderSize} from './song-header.js';

const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
const operations = new Map();
for (const [op, name] of controls.entries()) operations.set(name, op);
for (const [i, name] of settings.entries()) {
  if (name) operations.set(name, 0x18 + i);
}
for (const [i,name] of lateControls.entries()) operations.set(name,0x1b+i);
operations.set('END', 0x17);
operations.set('SKIP_BYTE', 0x19);
operations.set('TL_BIAS', 0x19);

function number(token, max) {
  if (!/^(?:\$[\da-f]+|0x[\da-f]+|\d+)$/i.test(token)) throw Error('Expected a number, got ' + token);
  const value = Number(token.replace('$', '0x'));
  if (value > max) throw Error('Operand out of range: ' + token);
  return value;
}

function word(value) {
  return [(value >> 8) & 255, value & 255];
}

export function assembleTrack(source, {version, base = 0} = {}) {
  return assembleLines(source.split(/\r?\n/), version, base, 0);
}

function assembleLines(lines, version, base, lineOffset, sourceLines) {
  const relative = usesRelativeBranches(version);
  if (!Number.isInteger(base) || base < 0 || base > 0xffff) throw RangeError('Invalid track base');
  const data = [], branches = [], labels = new Map();
  let track;
  let lineNumber = lineOffset;
  try {
    for (const line of lines) {
      lineNumber++;
      const text = line.split(';;', 1)[0].trim();
      if (!text) continue;
      if (text.endsWith(':')) {
        const name = text.slice(0, -1);
        if (!identifier.test(name) || labels.has(name)) throw Error('Invalid or duplicate label: ' + name);
        labels.set(name, base + data.length);
        continue;
      }
      const [, operation, tail] = /^(\S+)(?:\s+(.*))?$/.exec(text);
      const name = operation.toUpperCase();
      const args = tail ? tail.split(',').map(arg => arg.trim()) : [];
      const expect = count => {
        if (args.length !== count) throw Error(name + ' expects ' + count + ' operands');
      };
      const start = data.length;
      if (name === 'TRACK') {
        expect(1);
        if (track || data.length || !/^(FM[1-8]|OKI[1-4])$/i.test(args[0]))
          throw Error('Expected one initial TRACK FM1–FM8 or OKI1–OKI4');
        track = args[0];
      } else if (name === 'DB') {
        if (!args.length) throw Error('DB expects raw bytes');
        for (const arg of args) data.push(number(arg, 255));
      } else if (name === 'NOTE' || name === 'REST') {
        expect(name === 'NOTE' ? 2 : 1);
        const duration = number(args.at(-1), 7);
        const pitch = name === 'NOTE' ? number(args[0], 31) : 0;
        if (!duration || (name === 'NOTE' && !pitch)) throw Error('Invalid duration or note code');
        data.push(duration * 32 + pitch);
      } else if (['LOOP','LOOP.L','LOOP_BREAK','GOTO'].includes(name)) {
        const counted = name === 'LOOP' || name === 'LOOP.L';
        if (name === 'LOOP.L' && !relative) throw Error('LOOP.L requires a 5.x revision');
        expect(name === 'GOTO' ? 1 : 3);
        if (name === 'GOTO') data.push(0x16);
        else data.push((counted ? 0x0e : 0x12) + number(args[0], 3), number(args[1], 255));
        const short = relative && name === 'LOOP';
        branches.push({offset: data.length, short, counted, target: args.at(-1), lineNumber});
        data.push(0);
        if (!short) data.push(0);
      } else {
        if (!supportsCommand(version,name)) throw Error(name+' is unavailable in driver '+version);
        const op = operations.get(name);
        if (op === undefined) throw Error('Unknown instruction: ' + name);
        expect(op < 4 || op === 0x17 ? 0 : 1);
        data.push(op);
        if (op === 5) data.push(...word(number(args[0], 65535)));
        else if (args.length) data.push(number(args[0], 255));
      }
      if (sourceLines) {
        for (let i = start; i < data.length; i++) sourceLines.set(base + i, lineNumber);
      }
      if (base + data.length > 0x10000) throw Error('Track exceeds the 16-bit address space');
    }

    for (const branch of branches) {
      lineNumber = branch.lineNumber;
      const {target, offset, short} = branch;
      if (identifier.test(target) && !labels.has(target)) throw Error('Unknown label: ' + target);
      const address = labels.has(target) ? labels.get(target) & 0xffff : number(target, 65535);
      const next = base + offset + (short ? 1 : 2);
      if (short) {
        const distance = (next - address) & 0xffff;
        if (distance > 127) throw Error('Short loop target out of range; use LOOP.L for a longer backward branch');
        data[offset] = distance;
      } else {
        const value = relative ? (address - next) & 0xffff : address;
        if (branch.counted && relative && value < 0x8000) throw Error('Long loop requires a negative displacement');
        [data[offset], data[offset + 1]] = word(value);
      }
    }
  } catch (error) {
    throw new SyntaxError('Line ' + lineNumber + ': ' + error.message);
  }
  return Uint8Array.from(data);
}

// Pack track bodies in declaration order. Each section has its own label scope.
export function assembleSong(source, options) {
  return buildSong(source, options);
}

export function assembleSongWithLines(source, options) {
  const lines = new Map();
  const bytes = buildSong(source, options, lines);
  return {bytes, lines};
}

function buildSong(source, {version, base = 0} = {}, sourceLines) {
  const relative = usesRelativeBranches(version);
  if (!Number.isInteger(base) || base < 0 || base + songHeaderSize > 0xffff)
    throw RangeError('Song header and first track must fit in the 16-bit address space');
  const header = new Uint8Array(songHeaderSize);
  let hasPriority=false;
  const bodies = [];
  let length = header.length;
  let section;

  function finishSection() {
    if (!section) return;
    const {lines, lineOffset, slot} = section;
    if (base + length > 0xffff) throw RangeError('Line ' + (lineOffset + 1) + ': no space for ' + slot);
    const body = assembleLines(lines, version, base + length, lineOffset, sourceLines);
    if (!body.length) throw SyntaxError('Line ' + (lineOffset + 1) + ': empty track ' + slot);
    header.set(word(relative ? length : base + length), 1 + 2 * slotOrder.indexOf(slot));
    bodies.push(body);
    length += body.length;
  }

  const slots = new Set();
  const lines = source.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    const text = line.split(';;', 1)[0].trim();
    if (version==='3.50' && /^PRIORITY(?:\s|$)/i.test(text)) {
      if (section || hasPriority) throw SyntaxError('Line '+(index+1)+': use PRIORITY once before TRACK');
      try { header[0]=number(text.slice(8).trim(),127); }
      catch(error) { throw SyntaxError('Line '+(index+1)+': '+error.message); }
      hasPriority=true;
      continue;
    }
    if (/^TRACK(?:\s|$)/i.test(text)) {
      finishSection();
      const slot = text.slice(5).trim().toUpperCase();
      if (!slotOrder.includes(slot) || slots.has(slot))
        throw SyntaxError('Line ' + (index + 1) + ': invalid or duplicate track ' + slot);
      slots.add(slot);
      section = {slot, lineOffset: index, lines: []};
    } else if (!section && text) {
      throw SyntaxError('Line ' + (index + 1) + ': expected TRACK before instructions or labels');
    }
    if (section) section.lines.push(line);
  }
  if (!section) throw SyntaxError('Song must declare at least one TRACK');
  finishSection();
  const bytes = new Uint8Array(length);
  bytes.set(header);
  let offset = header.length;
  for (const body of bodies) {
    bytes.set(body, offset);
    offset += body.length;
  }
  return bytes;
}
