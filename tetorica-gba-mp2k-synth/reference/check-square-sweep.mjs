// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {SquareOutput,squareFrequency} from '../pcm-square.mjs';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const archive=process.argv[2];
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const cases=[0,7,8,9,16,24,17,19,27,35,43,55,79,95,111,127,128,145];
for (const raw of cases) {
  const mode='square1-60-2-sweep-'+raw;
  const rows=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','44','1',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim().split('\n').map(l=>l.split(','));
  const reg=Number(rows.find(r=>r[1]==='Q' && r[2]==='0')[3]);
  assert.equal(reg,raw>=16 && raw<128 ? raw : 8,mode);
  const [,start,stop]=rows.filter(r=>r[1]==='Z').map(r=>Number(r[2]));
  assert.ok(stop>start);
  const osc=new SquareOutput(), rate=48000;
  const voice={id:1,hz:squareFrequency(60),duty:2,sweep:raw<128 ? raw : 0};
  const changes=(event)=>rows.filter(r=>r[1]===event && +r[0]>=start && +r[0]<stop-5)
    .map(r=>[+r[0],+r[3]]);
  const expectedFreq=changes('F'),expectedLevel=changes('V');
  const freq=[],level=[],edges=[];
  let previous=0;
  for (let i=0;i<stop-5;i++) {
    const sign=Math.sign(osc.next(i>=start ? voice : null,rate));
    if (i<start) continue;
    if (freq.at(-1)?.[1]!==osc.frequency) freq.push([i,osc.frequency]);
    if ((level.at(-1)?.[1] ?? 0)!==osc.level) level.push([i,osc.level]);
    if (sign!==previous) edges.push(i);
    previous=sign;
  }
  for (const [actual,expected] of [[freq,expectedFreq],[level,expectedLevel]]) {
    assert.deepEqual(actual.map(v=>v[1]),expected.map(v=>v[1]),mode);
    actual.forEach(([t],i)=>assert.ok(Math.abs(t-expected[i][0])<=4,mode+' timing '+t+' vs '+expected[i][0]));
  }
  // Compare a full wave period within every stable, audible frequency interval.
  const refEdges=changes('Y').map(r=>r[0]);
  for (let i=0;i<freq.length;i++) {
    const from=freq[i][0]+5,to=Math.min(freq[i+1]?.[0] ?? stop-5,level.find(r=>!r[1])?.[0] ?? stop-5)-5;
    const period=es=>{const j=es.findIndex(t=>t>=from);return j>=0 && es[j+2]<to ? es[j+2]-es[j] : null;};
    const reference=period(refEdges),actual=period(edges);
    if (reference!==null && actual!==null) assert.ok(Math.abs(reference-actual)<=2,mode+' wave period');
  }
}
console.log(cases.length+' Square 1 sweep cases match NR10, pitch, waveform periods and mute timing.');
