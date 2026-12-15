// SPDX-License-Identifier: BSD-3-Clause
import {mdxBankName} from '../synth-x-fm2151/mdx.js';

const banksBySong = new WeakMap();
const directory = file => (file.webkitRelativePath || '').split('/').slice(0, -1).join('/');

export function associateMdxBanks(tracks, files, selected) {
  const banks = files.filter(file => /\.pdx$/i.test(file.name));
  if (!banks.length) return;
  for (const track of tracks) {
    if (!/\.mdx$/i.test(track.name)) continue;
    let previous = banksBySong.get(track) ?? [];
    if (track === selected && banks.length === 1) {
      const name = banks[0].name.toLowerCase();
      previous = previous.filter(file => file.name.toLowerCase() !== name);
    }
    banksBySong.set(track, [...new Set([...previous, ...banks])]);
  }
}

export function matchingMdxBank(track, bytes) {
  const bankName = mdxBankName(bytes);
  if (!bankName) return null;
  const name = bankName.toLowerCase();
  const matches = (banksBySong.get(track) ?? []).filter(file => file.name.toLowerCase() === name &&
    (!track.archiveRoot || !file.archiveRoot || track.archiveRoot === file.archiveRoot));
  const nearby = matches.filter(file => directory(file) === directory(track));
  const candidates = nearby.length ? nearby : matches;
  if (candidates.length === 1) return candidates[0];
  const reason = candidates.length ? 'Multiple matching PDX files. ' : '';
  throw new Error(reason + 'Import ' + bankName + ' for ' + track.name + '.');
}

export async function importMdx(track, buffer) {
  const bytes = new Uint8Array(buffer);
  const bank = matchingMdxBank(track, bytes);
  const pdx = bank ? await bank.arrayBuffer() : null;
  const worker = new Worker(new URL('./mdx_worker.js', import.meta.url), {type:'module'});
  try {
    return await new Promise((resolve, reject) => {
      worker.onerror = event => reject(new Error(event.message || 'MDX conversion failed.'));
      worker.onmessage = ({data}) => data.error ? reject(new Error(data.error)) : resolve(data);
      worker.postMessage({bytes, bank:pdx && new Uint8Array(pdx), bankName:bank?.name}, pdx ? [buffer,pdx] : [buffer]);
    });
  } finally {
    worker.terminate();
  }
}
