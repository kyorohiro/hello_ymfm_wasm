// SPDX-License-Identifier: BSD-3-Clause
// Encoding sources and version boundaries are listed in OPCODES.md.
import {lateControls, controls, settings, usesRelativeBranches} from './encoding.js';

function hex(value, width = 2) {
  return '$' + value.toString(16).toUpperCase().padStart(width, '0');
}

function instructionSize(op, input, offset, relative) {
  if (op < 4 || op === 0x17 || op >= 0x20) return 1;
  if (op === 5 || op === 0x16) return 3;
  if (op >= 0x0e && op <= 0x11) {
    // Without the discriminator the minimum valid relative instruction is three bytes.
    if (relative && !(input[offset + 2] & 0x80)) return 3;
    return 4;
  }
  if (op >= 0x12 && op <= 0x15) return 4;
  return 2;
}

// Linear listing of a single bounded track slice. PC is a Z80 address.
export function disassembleTrack(input, {version, base = 0} = {}) {
  if (!(input instanceof Uint8Array)) throw new TypeError('Expected track bytes');
  const relative = usesRelativeBranches(version);
  if (!Number.isInteger(base) || base < 0 || base > 0xffff || base + input.length > 0x10000)
    throw new RangeError('Track slice must fit in the 16-bit address space');
  const rows = [];
  for (let offset = 0; offset < input.length;) {
    const row = decodeInstruction(input, offset, base, relative, version);
    rows.push(row);
    offset += row.bytes.length;
  }
  return rows;
}

// 1941 increments the window address after each read. Unread branch
// operands are skipped by arithmetic on the PC, without a bank select.
export function fetchPc(version,pc,count) {
  if(version!=='2.00' || pc+count<=0xc000)return (pc+count)&0xffff;
  for(let i=0;i<count;i++)pc=(pc>=0xc000 ? pc-0x4000 : pc)+1;
  return pc;
}

export function fallthrough(version,row) {
  if(version==='2.00' && (row.mnemonic==='LOOP' || row.mnemonic==='LOOP_BREAK'))
    return fetchPc(version,row.pc,2)+2;
  return fetchPc(version,row.pc,row.bytes.length);
}

// Linear disassembly stays byte-for-byte. Only mapped inspection and
// execution gather non-contiguous operands from the 1941 program window.
export function decodeMapped(input,offset,base,relative,version) {
  const pc=base+offset;
  if(version!=='2.00' || pc<0xbffe)return decodeInstruction(input,offset,base,relative,version);
  const size=instructionSize(input[offset],input,offset,relative);
  const data=[];
  for(let i=0;i<size;i++) {
    const index=fetchPc(version,pc,i)-base;
    if(index<0 || index>=input.length)break;
    data.push(input[index]);
  }
  return decodeInstruction(Uint8Array.from(data),0,pc,relative,version);
}

// Called with an in-bounds offset and a validated revision/address context.
export function decodeInstruction(input, offset, base, relative, version) {
  const pc = base + offset;
  const op = input[offset];
  // Unknown length outside the measured dispatch table. Keep the next byte intact.
  if (op < 0x20 && ((version === '2.00' && op >= 0x1a) || (['3.50','4.25'].includes(version) && op >= 0x1b)))
    return {pc,bytes:[op],mnemonic:'DB',operands:[hex(op)],target:null,status:'unknown'};
  const size = instructionSize(op, input, offset, relative);
  const bytes = Array.from(input.subarray(offset, offset + size));
  const row = {pc, bytes, mnemonic: '', operands: [], target: null, status: 'decoded'};
  if (bytes.length < size) {
    row.mnemonic = 'DB';
    row.operands = bytes.map(value => hex(value));
    row.status = 'truncated';
    return row;
  }
  if (op >= 0x20) {
    const pitch = op & 31;
    row.mnemonic = pitch ? 'NOTE' : 'REST';
    if (pitch) row.operands.push(hex(pitch));
    row.operands.push(String(op >> 5));
  } else if (op >= 0x0e && op <= 0x16) {
    if (op === 0x16) row.mnemonic = 'GOTO';
    else {
      const counted = op <= 0x11;
      row.mnemonic = counted ? 'LOOP' : 'LOOP_BREAK';
      row.operands.push(String(op - (counted ? 0x0e : 0x12)), hex(bytes[1]));
    }
    if (relative && op <= 0x11 && size === 3) {
      row.target = (pc + size - bytes[2]) & 0xffff;
    } else {
      const word = bytes[size - 2] * 256 + bytes[size - 1];
      const displacement = word >= 0x8000 ? word - 0x10000 : word;
      row.target = relative ? (pc + size + displacement) & 0xffff : word;
    }
    row.operands.push(hex(row.target, 4));
  } else {
    row.mnemonic = op === 0x17 ? 'END' : controls[op] ?? settings[op - 0x18];
    if (op === 0x19) row.mnemonic = relative || version === '2.00' ? 'SKIP_BYTE' : 'TL_BIAS';
    if (relative && op >= 0x1b) row.mnemonic = lateControls[op-0x1b];
    if (!row.mnemonic) {
      row.mnemonic = 'DB';
      row.status = 'unknown';
      row.operands = bytes.map(value => hex(value));
    } else if (size === 3) row.operands.push(hex(bytes[1] * 256 + bytes[2], 4));
    else if (size === 2) row.operands.push(hex(bytes[1]));
  }
  return row;
}

export function formatInstruction(row) {
  const raw = row.bytes.map(value => hex(value).slice(1)).join(' ');
  const instruction = [row.mnemonic, row.operands.join(', ')].filter(Boolean).join(' ');
  const comment = row.status === 'decoded' ? '' : '  ;; ' + row.status;
  return hex(row.pc, 4) + '  ' + raw.padEnd(11) + '  ' + instruction + comment;
}

// Preserve a long counted-loop encoding even when its target fits the short form.
export function formatSource(row, version) {
  const longLoop = row.mnemonic === 'LOOP' && row.bytes.length === 4 && usesRelativeBranches(version);
  return [longLoop ? 'LOOP.L' : row.mnemonic, row.operands.join(', ')].filter(Boolean).join(' ');
}
