// SPDX-License-Identifier: BSD-3-Clause
// Render two miniGSFs from a user-supplied multitrack ZIP, without audio hardware.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {basename} from 'node:path';
import {openMusicArchive} from '../../docs/vgm_analyzer/archive_import.js';
import {openGsfRenderer} from '../../docs/vgm_analyzer/gsf/renderer.js';

const path = process.argv[2];
if (!path) throw new Error('Usage: node scripts/gba-gsf/check-archive.mjs <set.zip>');
const archive = new File([await readFile(path)], basename(path));
const members = await openMusicArchive(archive, 0);
const set = members.map(file => ({file,path:file.webkitRelativePath}));
const songs = set.filter(entry => /\.minigsf$/i.test(entry.path));
assert.ok(songs.length >= 2);
const module = await WebAssembly.compile(await readFile(new URL('../../docs/vgm_analyzer/gsf/skyemu-gsf.wasm',import.meta.url)));
async function fingerprint(song) {
  const renderer = await openGsfRenderer(song.path,set,module);
  const hash = createHash('sha256');
  let peak = 0;
  for (let block = 0; block < 64; ++block) {
    const {left,right,ended} = renderer.process();
    for (const samples of [left,right]) {
      for (const sample of samples) peak = Math.max(peak,Math.abs(sample));
      hash.update(Buffer.from(samples.buffer));
    }
    if (ended) break;
  }
  assert.ok(peak > 1 / 32768, song.path + ' produced silence');
  return hash.digest('hex');
}
const first = await fingerprint(songs[0]);
assert.notEqual(await fingerprint(songs[1]),first,'Two song selections produced identical PCM');
assert.equal(await fingerprint(songs[0]),first,'Restart produced different PCM');
console.log(archive.name, songs.length, 'tracks. First two PCM captures differ and restart is repeatable.');
