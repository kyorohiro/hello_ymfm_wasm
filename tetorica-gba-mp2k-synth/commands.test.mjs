// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {commandPreview,parseCommands} from './pcm-commands.mjs';
import {factorySongs,parseScore} from './pcm-song-files.mjs';
import {compileSong} from './pcm-song.mjs';

test('GOTO repeats just the bass; the lead advances to FINE',()=>{
  const song=parseScore(factorySongs['track-jump.json']);
  const [lead,bass]=commandPreview(song).tracks;
  assert.deepEqual(lead.notes.map(n=>[n.tick,n.note]),[[0,60],[48,64],[96,67],[144,72]]);
  assert.equal(bass.notes.length,16);
  assert.deepEqual(bass.notes.slice(-2).map(n=>[n.tick,n.note]),[[336,48],[360,55]]);
});

test('VOICE and overlapping notes keep source order at the same tick',()=>{
  const song={version:1,commandTracks:['VOICE 1\nN18 Cn3, v096\nVOICE 2\nN12 Gn3, v080\nW24\nFINE']};
  const attacks=compileSong(song).events.filter(e=>e.noteId!==undefined && !e.off);
  assert.deepEqual(attacks.map(e=>[e.frame,e.program,e.note,e.velocity]),[[0,1,60,96],[0,2,67,80]]);
});

test('reject unknown labels, invalid lengths and zero-time GOTO cycles',()=>{
  assert.throws(()=>parseCommands('GOTO missing'),/Line 1: Unknown label/);
  assert.throws(()=>parseCommands('N25 Cn3, v096'),/Unknown instruction/);
  assert.throws(()=>commandPreview({version:1,commandTracks:['a:\nW00\nGOTO a']}),/Track 1.*Loop needs/);
  assert.throws(()=>parseCommands('VOL 128'),/0–127/);
});
