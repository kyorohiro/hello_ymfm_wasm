// SPDX-License-Identifier: BSD-3-Clause
import {usesRelativeBranches} from './encoding.js';
import {readSongHeader, songHeaderSize} from './song-header.js';
import {decodeMapped,fallthrough,fetchPc} from './disassembler.js';

export const address = n => '$'+n.toString(16).toUpperCase().padStart(4,'0');

export function parseAddress(text) {
  const match = /^(?:\$|0x)?([0-9a-f]{1,4})$/i.exec(text.trim());
  if (!match) throw Error('Enter a hexadecimal address from $0000 to $FFFF.');
  return parseInt(match[1],16);
}

// Walk possible successors, never execute instructions. Shared track entries
// and back edges share one row. An unknown length cannot imply a successor.
export function inspectImage(bytes, {version,base,headerAddress}) {
  if (!Number.isInteger(base) || !Number.isInteger(headerAddress))
    throw Error('Missing sequence mapping.');
  const {tracks} = readSongHeader(bytes,{version,base,headerAddress});
  const relative = usesRelativeBranches(version);
  const rows = new Map(), pending = tracks.map(t=>t.entry);
  const owner = new Int32Array(bytes.length).fill(-1);
  const end = base+bytes.length;
  const inHeader = pc => pc>=headerAddress && pc<headerAddress+songHeaderSize;
  let problem = '';
  while (pending.length) {
    const pc = pending.pop();
    if (rows.has(pc)) continue;
    const row = decodeMapped(bytes,pc-base,base,relative,version);
    rows.set(pc,row);
    const next = fallthrough(version,row);
    if (row.status === 'decoded') {
      for (let i=0;i<row.bytes.length;i++) {
        const p=fetchPc(version,pc,i);
        if (inHeader(p)) { row.status='instruction overlaps header'; break; }
        if (owner[p-base] !== -1) { row.status='overlapping instructions'; break; }
        owner[p-base]=pc;
      }
      const targets = row.target === null ? [] : [row.target];
      if (row.mnemonic !== 'END' && row.mnemonic !== 'GOTO') targets.push(next & 0xffff);
      for (const target of targets) {
        if (target < base || target >= end || inHeader(target))
          row.status='invalid destination '+address(target);
        else pending.push(target);
      }
    }
    if (row.status !== 'decoded') problem ||= address(pc)+' · '+row.status;
  }
  return {tracks,rows,problem};
}

// Program ROM, not MSM6295 sample ROM. This is a straight-line projection
// starting at the supplied logical PC. Branches can change the next fetch.
export function programWindow(version,pc,size) {
  if (!['2.00','4.25'].includes(version) || pc<0x8000 || pc>0xffff) return [];
  const reads=[];
  for(let i=0;i<size && pc>=0x8000 && pc<=0xffff;i++) {
    const window=0x8000+(pc&0x3fff);
    reads.push({bank:pc>>14&1,window});
    // 1941 increments the window address after reading the upper bank.
    pc=fetchPc(version,pc,1);
  }
  return reads;
}
