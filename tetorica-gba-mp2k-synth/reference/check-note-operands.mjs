// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {compileSong} from '../pcm-song.mjs';

const archive=process.argv[2];
if (!archive) throw Error('Pass the AE7J Fire Emblem GSF archive');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
function snapshots(form) {
  const output=execFileSync(process.execPath,[capture,archive,'000a Chapter Introduction.minigsf',
    '52','1','chapter-operands-'+form,'--scan-song'],{encoding:'utf8'});
  return output.trim().split('\n').map(line=>line.split(',').map(Number));
}
const full=snapshots('full');
assert.deepEqual(snapshots('short'),full);
const {events}=compileSong({version:1,bpm:150,commandTracks:[
  'N03\nW06\nN03 Cn3, v096\nW06\nPATT riff\nTIE\nW06\nEOT\nW06\nFINE\nriff:\nN03 En3\nW06\nN03 Gn3, v048\nW06\nN03\nW06\nPEND'
]},224);
const attacks=events.filter(e=>e.noteId!==undefined && !e.off);
assert.equal(attacks.length,6);
const expected=attacks.flatMap(e=>{
  const end=events.find(r=>r.off && r.noteId===e.noteId).frame;
  return Array.from({length:end-e.frame},(_,i)=>[e.frame+i,e.note,e.velocity]);
});
assert.deepEqual(full.map(row=>[row[0]-3,row[3],row[10]]),expected);
console.log('AE7J: 6 attacks; all occupied updates match in explicit, abbreviated and compiled tracks.');
