// SPDX-License-Identifier: BSD-3-Clause
// Container layout: https://www.nesdev.org/wiki/NSFe
import {readNsfHeader} from './driver.js';

const supported = new Set(['INFO','BANK','RATE','DATA','NEND','tlbl','plst','time','fade']);
const fourCC = bytes => String.fromCharCode(...bytes);

export function parseNsfe(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (fourCC(bytes.subarray(0, 4)) !== 'NSFE') throw Error('Invalid NSFe signature');
  const chunks = new Map();
  for (let offset = 4; offset < bytes.length;) {
    if (bytes.length - offset < 8) throw Error('Truncated NSFe chunk header');
    const size = view.getUint32(offset, true);
    const tag = fourCC(bytes.subarray(offset + 4, offset + 8));
    offset += 8;
    if (size > bytes.length - offset) throw Error('Truncated NSFe chunk: ' + tag);
    if (supported.has(tag)) {
      if (chunks.has(tag)) throw Error('Duplicate NSFe chunk: ' + tag);
      if (tag === 'DATA' && !chunks.has('INFO')) throw Error('NSFe DATA precedes INFO');
      chunks.set(tag, bytes.subarray(offset, offset + size));
    } else if (!/^[a-z]/.test(tag)) {
      throw Error('Unsupported mandatory NSFe chunk: ' + tag);
    }
    offset += size;
    if (tag === 'NEND') break;
  }

  const info = chunks.get('INFO'), data = chunks.get('DATA');
  if (!info || info.length < 9 || !data?.length || chunks.get('NEND')?.length !== 0)
    throw Error('NSFe requires INFO, DATA and an empty NEND');
  if (data.length > 0x100000) throw Error('Unsupported NSF memory layout');
  const nsf = new Uint8Array(128 + data.length);
  nsf.set([78,69,83,77,26,1,info[8],(info[9] ?? 0) + 1]);
  nsf.set(info.subarray(0, 6), 8);
  nsf.set(info.subarray(6, 8), 122);
  if (chunks.has('BANK')) nsf.set(chunks.get('BANK').subarray(0, 8), 112);
  if (chunks.has('RATE')) {
    const rate = chunks.get('RATE');
    if (rate.length < 2) throw Error('Incomplete NSFe NTSC rate');
    nsf.set(rate.subarray(0, 2), 110);
  }
  nsf.set(data, 128);
  const {count, first} = readNsfHeader(nsf);
  const titles = new TextDecoder().decode(chunks.get('tlbl')).split('\0');
  function seconds(tag, index) {
    const field = chunks.get(tag);
    if (!field || (index + 1) * 4 > field.length) return undefined;
    const ms = view.getInt32(field.byteOffset - bytes.byteOffset + index * 4, true);
    return ms >= 0 ? ms / 1000 : undefined;
  }
  const order = chunks.get('plst') ?? Array.from({length: count}, (_, i) => (first - 1 + i) % count);
  if (!order.length) throw Error('Empty NSFe playlist');
  const entries = Array.from(order, index => {
    if (index >= count) throw Error('Invalid NSFe playlist track');
    return {id: index + 1, title: titles[index], seconds: seconds('time', index), fadeSeconds: seconds('fade', index)};
  });
  return {nsf: nsf.buffer, entries, banked: chunks.has('BANK')};
}

const parsedFiles = new WeakMap();
export function loadNsfe(file) {
  if (!parsedFiles.has(file)) {
    const reading = file.arrayBuffer().then(parseNsfe).catch(error => {
      parsedFiles.delete(file);
      throw error;
    });
    parsedFiles.set(file, reading);
  }
  return parsedFiles.get(file);
}
