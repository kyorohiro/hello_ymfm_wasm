// SPDX-License-Identifier: BSD-3-Clause
import {usesRelativeBranches} from './encoding.js';

export const slotOrder = Object.freeze([
  'FM1', 'FM2', 'FM3', 'FM4', 'FM5', 'FM6', 'FM7', 'FM8',
  'OKI1', 'OKI2', 'OKI3', 'OKI4'
]);

export const songHeaderSize = 1 + 2 * slotOrder.length;

// One mapped Z80 address window. headerAddress and returned entries are CPU addresses.
export function readSongHeader(bytes, {version, base = 0, headerAddress = base} = {}) {
  const relative = usesRelativeBranches(version);
  if (!(bytes instanceof Uint8Array)) throw TypeError('Expected song image bytes');
  const end = base + bytes.length;
  if (!Number.isInteger(base) || base < 0 || base > 0xffff || end > 0x10000)
    throw RangeError('Song image must fit in the 16-bit address space');
  if (!Number.isInteger(headerAddress) || headerAddress < base || headerAddress + songHeaderSize > end)
    throw RangeError('Incomplete CPS1 song header at supplied address');

  const start = headerAddress - base;
  const flags = bytes[start];
  if (flags & 0x80) throw Error('Unsupported CPS1 song header flag bit 7');
  const tracks = [];
  for (const [index, slot] of slotOrder.entries()) {
    const offset = start + 1 + 2 * index;
    const pointer = bytes[offset] * 256 + bytes[offset + 1];
    if (pointer === 0) continue;
    const entry = relative ? headerAddress + pointer : pointer;
    if (entry < base || entry >= end)
      throw RangeError(slot + ' entry outside supplied song image: $' + entry.toString(16));
    if (entry >= headerAddress && entry < headerAddress + songHeaderSize)
      throw RangeError(slot + ' entry overlaps song header');
    tracks.push({slot, pointer, entry});
  }
  if (!tracks.length) throw Error('Song header contains no active tracks');
  return {flags, tracks};
}
