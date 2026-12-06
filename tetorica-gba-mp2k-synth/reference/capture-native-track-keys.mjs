// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const cases=[];
for (const mode of ['pitched','fixed','bend','fixedbend','lfo0','lfo4','lfo8','fixedlfo4','fixedplain','lfolive','gain','fixedgain','gainfx']) for (const key of (['pitched','fixed'].includes(mode) ? [48,60,61,64,67,72] : [60])) {
  const rows=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','12','1','players-bg-first-keys-'+mode+'-'+key],
    {encoding:'utf8'}).trim().split('\n').map(line=>line.split(','));
  const fifo={};
  for (const side of ['A','B']) {
    const samples=Buffer.from(rows.filter(r=>r[1]==='W' && r[2]===side).map(r=>Number(r[3])));
    assert.ok(samples.length>=480+24*224);
    fifo[side]=Array.from({length:24},(_,tick)=>{
      const start=480+tick*224;
      return createHash('sha256').update(samples.subarray(start,start+224)).digest('hex');
    });
  }
  cases.push({mode,key,fifo});
}
assert.equal(new Set(cases.filter(c=>c.mode==='fixed').map(c=>c.fifo.A.join())).size,1);
assert.equal(new Set(cases.filter(c=>c.mode==='pitched').map(c=>c.fifo.A.join())).size,6);
const reference=mode=>cases.find(c=>c.mode===mode && c.key===60).fifo;
assert.deepEqual(reference('fixedbend'),reference('fixed'));
assert.notDeepEqual(reference('bend'),reference('pitched'));
assert.deepEqual(reference('lfo0'),reference('lfo4'));
assert.deepEqual(reference('fixedplain'),reference('fixedlfo4'));
assert.notDeepEqual(reference('lfo0'),reference('lfo8'));
for (const side of ['A','B']) {
  assert.deepEqual(reference('gain')[side].slice(6,8),reference('gainfx')[side].slice(6,8));
  assert.notEqual(reference('gain')[side][2],reference('gainfx')[side][2]);
}
console.log(JSON.stringify(cases,null,2));
