// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {compileSong} from '../pcm-song.mjs';

const archives=process.argv.slice(2);
assert.equal(archives.length,3,'Pass Sonic Advance, Fire Emblem and Pokémon Emerald GSF ZIPs');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const source='N12 Cn3, v096, gtp0\nW24\nN12 Cn3, v096, gtp1\nW24\nN12 Cn3, v096, gtp2\nW24\nN12\nW24\nN12 Cn3, v096, gtp127\nW96\nW96\nFINE';
const {events}=compileSong({version:1,bpm:150,commandTracks:[source]},176);
for (const [i,[profile,track]] of [['sonic','01 Opening.minigsf'],['chapter','000a Chapter Introduction.minigsf'],['emerald','01 Match Call Registration.minigsf']].entries()) {
  const csv=execFileSync(process.execPath,[capture,archives[i],track,'245','1',profile+'-gate-length','--scan-song'],{encoding:'utf8'});
  const actual=csv.trim().split('\n').map(line=>line.split(',').map(Number)).map(row=>[row[0]-3,row[3],row[10]]);
  const expected=[];
  if (profile==='sonic') {
    for (const e of events.filter(e=>!e.off && e.noteId!==undefined)) {
      const end=events.find(r=>r.off && r.noteId===e.noteId).frame;
      for (let frame=e.frame;frame<end;frame++) expected.push([frame,e.note,e.velocity]);
    }
  } else {
    for (const [i,keys] of [[60,0],[60,1],[60,2],[2],[60,127]].entries())
      for (let frame=i*24;frame<i*24+12;frame++)
        for (const key of keys) expected.push([frame,key,96]);
  }
  assert.deepEqual(actual,expected,profile+' occupied PCM slots per update');
  console.log(profile,actual.length,'occupied slot updates matched');
}

const wait139='W96\nW24\nW18\nW01';
const together=compileSong({version:1,bpm:150,commandTracks:[
  'TEMPO 75\nW96\nN12 Cn3, v096, gtp127\nW96\nW96\nFINE',
  'W96\nTIE En3, v096\n'+wait139+'\nEOT En3\nW96\nFINE',
  'W96\n'+wait139+'\nN03 Gn3, v096\nW96\nFINE'
]},176);
const csv=execFileSync(process.execPath,[capture,archives[0],'01 Opening.minigsf',
  '246','1','sonic-gate-clock','--scan-song'],{encoding:'utf8'});
const rows=csv.trim().split('\n').map(line=>line.split(',').map(Number));
for (const e of together.events.filter(e=>!e.off && e.noteId!==undefined)) {
  const end=together.events.find(r=>r.off && r.noteId===e.noteId).frame;
  const seen=rows.filter(row=>row[3]===e.note);
  assert.deepEqual(seen.map(row=>row[0]-3),Array.from({length:end-e.frame},(_,i)=>i+e.frame));
}
console.log('ASOJ: extended gate release, EOT and third-track attack coincide at update 235.');
