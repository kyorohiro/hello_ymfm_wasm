// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readHesPlaylists} from './hes/subtunes.js';

test('HES lists resolve relative paths and retain listed titles, IDs and order', async () => {
  const song = {name:'music.hes', webkitRelativePath:'root/a/music.hes'};
  const other = {...song, webkitRelativePath:'root/b/music.hes'};
  const lines = ['# notes', '../A/Music.HES::HES,$0B,Short\\, hit,7,,0', '../a/music.hes::HES,3,Theme,1:17,,10', '../a/music.hes::HES,256,Invalid', 'unrelated.mp3'];
  const list = {name:'list.m3u', webkitRelativePath:'root/lists/list.m3u', arrayBuffer:async()=>new TextEncoder().encode(lines.join('\r\n')).buffer};
  const lists = await readHesPlaylists([song, other, list],[song,other]);
  assert.equal(lists.has(other),false);
  assert.deepEqual(lists.get(song),[{id:11,title:'Short, hit',seconds:7}, {id:3,title:'Theme',seconds:77,fadeSeconds:10}]);
});
