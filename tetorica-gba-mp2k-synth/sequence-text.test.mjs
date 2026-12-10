// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {factorySongs} from './pcm-song-files.mjs';
import {compileSong} from './pcm-song.mjs';
import {formatSequence,parseSequence} from './pcm-sequence-text.mjs';

for (const [name,json] of Object.entries(factorySongs)) {
  test('whole-song text preserves playback of '+name,()=>{
    const song=JSON.parse(json);
    assert.deepEqual(compileSong(parseSequence(formatSequence(song))),compileSong(song));
  });
}
test('comments, accidentals and unsorted attacks preserve their meaning',()=>{
  const text='PPQ 24\nTRACK 1\n AT 24 NOTE G#4, 12 ;; second beat\n AT 0 NOTE C#4, 8 # first beat';
  const song=parseSequence(text);
  assert.deepEqual(song.tracks[0].notes.map(n=>n.note),[68,61]);
  assert.deepEqual(compileSong(parseSequence(formatSequence(song))),compileSong(song));
});
