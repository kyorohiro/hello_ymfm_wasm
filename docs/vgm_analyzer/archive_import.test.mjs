import test from 'node:test';
import assert from 'node:assert/strict';
import {song} from '../../test/support/x-mdx-score.mjs';
import {associateMdxBanks,matchingMdxBank} from './mdx_import.js';
import {openMusicArchive} from './archive_import.js';
import {createStoredZipBytes} from './stored_zip.js';
import {readHesPlaylists} from './hes/subtunes.js';

function archive(files) {
  const zip = createStoredZipBytes(Object.entries(files).map(([name, text]) => ({
    name, data: new TextEncoder().encode(text),
  })));
  return new File([zip], 'music.zip');
}

test('relative M3U paths stay with their NSF when two ZIPs have identical member names', async () => {
  const group = (title, index) => openMusicArchive(archive({
    'nes/list.m3u': 'song.nsf::NSF,1,' + title,
    'nes/song.nsf': 'sample',
    'notes.txt': 'ignored',
  }), index);
  const files = [...await group('First', 0), ...await group('Second', 1)];
  const tracks = files.filter(file => file.name === 'song.nsf');
  const lists = await readHesPlaylists(files, tracks);
  assert.equal(files.length, 4);
  assert.deepEqual(tracks.map(file => lists.get(file)[0].title), ['First', 'Second']);
});

test('an archive without music and ambiguous companion paths report errors', async () => {
  await assert.rejects(openMusicArchive(archive({'readme.txt':'text'}), 0), /No supported/);
  await assert.rejects(openMusicArchive(archive({'A.sid':'a','a.sid':'b'}), 0), /Ambiguous/);
});

test('MDX resolves a case-insensitive PDX name within its own ZIP', async () => {
  const score = song([0xf1,0], 'Kit');
  const groups = await Promise.all([0,1].map(index => openMusicArchive(archive({
    'songs/tune.MDX': '', 'banks/KIT.PDX': String(index)
  }), index)));
  const files = groups.flat(), tracks = files.filter(file => file.name === 'tune.MDX');
  associateMdxBanks(tracks, files);
  for (const [index,track] of tracks.entries()) assert.equal(await matchingMdxBank(track,score).text(), String(index));
  const loose = new File([score], 'loose.mdx');
  associateMdxBanks([loose], files);
  assert.throws(() => matchingMdxBank(loose, score), /Multiple matching/);
  associateMdxBanks([loose], [groups[1].find(file => file.name === 'KIT.PDX')], loose);
  assert.equal(await matchingMdxBank(loose, score).text(), '1');
});
