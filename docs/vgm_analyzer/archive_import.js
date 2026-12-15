// SPDX-License-Identifier: BSD-3-Clause
import {readZipEntries, MAX_CASSETTE_BYTES} from './zip_reader.js';
import {crc32} from './stored_zip.js';

const musicMember = /\.(?:vgm|vgz|s98|gym|mdx|pdx|gbs|nsfe?|hes|m3u|spc|sid|gsf|minigsf|gsflib|2sf|mini2sf|2sflib|ssf|minissf|ssflib|psf|minipsf|psf1?lib)$/i;

export async function openMusicArchive(archive, index, memberPattern = musicMember) {
  if (archive.size > MAX_CASSETTE_BYTES) throw new Error('ZIP exceeds the 16 MiB input limit.');
  const entries = await readZipEntries(new Uint8Array(await archive.arrayBuffer()), crc32);
  const files = [];
  const paths = new Set();
  for (const entry of entries) {
    if (!memberPattern.test(entry.path) || entry.path.split('/').includes('__MACOSX')) continue;
    const name = entry.path.split('/').pop();
    if (name.startsWith('._')) continue;
    const key = entry.path.toLowerCase();
    if (paths.has(key)) throw new Error('Ambiguous ZIP member: ' + entry.path);
    paths.add(key);
    const file = new File([await entry.read()], name);
    // M3U and console libraries resolve names relative to their own archive.
    Object.defineProperty(file, 'webkitRelativePath', {
      value: index + '/' + archive.name + '/' + entry.path,
    });
    Object.defineProperty(file, 'archiveRoot', {value:index + '/' + archive.name});
    files.push(file);
  }
  if (!files.length) throw new Error('No supported music or companion files in this ZIP.');
  return files;
}
