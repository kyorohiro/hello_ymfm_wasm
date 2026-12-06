// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const cases=[];
for (const type of [1,2,3,4]) for (const stage of ['attack','decay','release']) for (const axis of ['pan','vol']) {
  const mode=['psg-gain',type,stage,axis].join('-');
  const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','64','1',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const rows=csv.trim().split('\n').map(row=>row.split(','));
  const origin=Number(rows.find(row=>row[1]==='G' && +row[2]===129 && +row[0]>500000)[0]);
  assert.ok(rows.some(row=>row[1]==='S' && +row[0]>=(origin+140*280896)*48000/16777216));
  const events=[];
  for (const [clock,op,addr,value] of rows) {
    if (op!=='G' && op!=='T') continue;
    const tick=Math.round((clock-origin)/280896);
    if (tick>=0 && tick<140) events.push([tick,+addr,+value]);
  }
  cases.push({type,stage,axis,events});
}
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
