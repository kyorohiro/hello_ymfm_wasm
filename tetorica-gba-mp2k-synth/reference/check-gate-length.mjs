// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {commandPreview} from '../pcm-commands.mjs';

const archives=process.argv.slice(2);
assert.equal(archives.length,3,'Pass Sonic Advance, Fire Emblem and Pokémon Emerald GSF ZIPs');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const source='N12 Cn3, v096, gtp0\nW24\nN12 Cn3, v096, gtp1\nW24\nN12 Cn3, v096, gtp2\nW24\nN12\nW24\nN12 Cn3, v096, gtp127\nW96\nW96\nFINE';
const {tracks:[sequence]}=commandPreview({version:1,bpm:150,commandTracks:[source]});
for (const [i,[profile,track]] of [['sonic','01 Opening.minigsf'],['chapter','000a Chapter Introduction.minigsf'],['emerald','01 Match Call Registration.minigsf']].entries()) {
  const csv=execFileSync(process.execPath,[capture,archives[i],track,'245','1',profile+'-gate-length','--scan-song'],{encoding:'utf8'});
  const actual=csv.trim().split('\n').map(line=>line.split(',').map(Number)).map(row=>[row[0]-3,row[3],row[10]]);
  const expected=[];
  if (profile==='sonic') {
    // This stimulus advances one driver tick per update. Compare score ticks directly.
    for (const e of sequence.notes) {
      for (let frame=e.tick;frame<e.tick+e.duration;frame++) expected.push([frame,e.note,e.velocity]);
    }
  } else {
    for (const [i,keys] of [[60,0],[60,1],[60,2],[2],[60,127]].entries())
      for (let frame=i*24;frame<i*24+12;frame++)
        for (const key of keys) expected.push([frame,key,96]);
  }
  assert.deepEqual(actual,expected,profile+' occupied PCM slots per update');
  console.log(profile,actual.length,'occupied slot updates matched');
}
