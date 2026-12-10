// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {factorySongs} from '../pcm-song-files.mjs';
import {compileSong} from '../pcm-song.mjs';

const archive=process.argv[2];
if (!archive) throw Error('Pass the ASOJ Sonic Advance GSF archive');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const song=JSON.parse(factorySongs['tempo-relay.json']);
const {events,endFrame}=compileSong(song,176);
const updates=470;
assert.ok(endFrame<updates-3);
const csv=execFileSync(process.execPath,[capture,archive,'01 Opening.minigsf',
  String(updates),'1','sonic-tempo-riff','--scan-song'],{encoding:'utf8'});
const rows=csv.trim().split('\n').map(line=>line.split(',').map(Number));
const attacks=events.filter(e=>e.noteId!==undefined && !e.off);
assert.equal(attacks.length,40);
const expected=Array.from({length:updates},()=>[]);
for (const e of attacks) {
  const end=events.find(r=>r.off && r.noteId===e.noteId).frame;
  for (let frame=e.frame;frame<end;frame++) expected[frame+3].push([e.note,e.velocity]);
}
const seen=Array.from({length:updates},()=>[]);
for (const row of rows) seen[row[0]].push([row[3],row[10]]);
for (let i=0;i<updates;i++) assert.deepEqual(seen[i].sort(),expected[i].sort(),'sound update '+(i-3));
console.log('ASOJ: 8 phrases, 40 attacks and releases matched. Last bass release at update',
  events.filter(e=>e.note===48 && e.off).at(-1).frame);
