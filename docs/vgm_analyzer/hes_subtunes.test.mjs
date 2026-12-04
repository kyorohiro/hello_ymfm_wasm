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

test('HES driver runs through the requested loops before fading once', async () => {
  const song = {name:'music.hes'};
  const timing = [
    ['10,4,2,3',18], ['10,6-,2,3',18], ['10,-,2,3',30], ['10,0-,2,2',20],
    ['10,4,2',14], ['10,4,2,1',10], ['10,4,2,0',undefined], [',4,2,3',undefined],
    ['10,,2,3',10], ['10,11-,2,3',10], ['10,bad-,2,3',10], ['10,4,2,bad',10],
  ];
  const lines = timing.map(([fields],id) => 'music.hes::HES,'+id+',Loop test,'+fields);
  const list = {name:'music.m3u', arrayBuffer:async()=>new TextEncoder().encode(lines.join('\n')).buffer};
  const entries = (await readHesPlaylists([song,list],[song])).get(song);
  assert.deepEqual(entries.map(e=>e.seconds),timing.map(([,seconds])=>seconds));
  for (const entry of entries) assert.equal(entry.fadeSeconds,entry.seconds ? 2 : undefined);
});
