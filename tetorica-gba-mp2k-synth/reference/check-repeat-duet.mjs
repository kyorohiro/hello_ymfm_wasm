// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {compileSong} from '../pcm-song.mjs';
import {factorySongs} from '../pcm-song-files.mjs';

const [archive,track]=process.argv.slice(2);
if (!archive || !track) throw Error('Pass the local GSF ZIP and miniGSF track name');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
function attacks(mode) {
  const rows=execFileSync(process.execPath,[capture,archive,track,'20','2','repeat-duet-'+mode],
    {encoding:'utf8',maxBuffer:8*1024*1024}).split('\n').map(row=>row.split(','))
    .filter(row=>row[1]==='S' && +row[4]===18);
  return rows.map(row=>[Math.round((row[0]-rows[0][0])/280896),+row[5]]);
}
const song=JSON.parse(factorySongs['repeat-duet.json']);
song.bpm=150; // Reference stimulus advances one tick per sound update.
const observed=attacks('written');
const expected=compileSong(song).events.filter(e=>e.noteId!==undefined && !e.off).map(e=>[e.frame,e.note]);
assert.deepEqual(observed,expected);
console.log('Unrolled control matches both tracks:',JSON.stringify(observed));
assert.deepEqual(attacks('goto').filter(([frame])=>frame<24),expected.filter(([frame])=>frame<24));
for (const count of [0,1,2,4]) console.log('Raw REPT',count,JSON.stringify(attacks(count)));
