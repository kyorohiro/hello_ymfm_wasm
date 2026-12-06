// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const cases=[];
for (const type of [1,2,3,4]) for (const [axis,constant,velocity,sustain] of [
  ['pan',127,127,8],['pan',17,50,15],['vol',64,127,11],['vol',0,73,8],
]) {
  const mode=['psg-gain',type,axis,constant,velocity,sustain,'keys'].join('-');
  const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','110','1',mode],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const rows=csv.trim().split('\n').map(row=>row.split(',')).filter(row=>row[1]==='G');
  const origin=Number(rows.find(row=>+row[2]===129 && +row[0]>500000)[0]);
  const result=Array.from({length:128},()=>[]);
  for (const [clock,,addr,value] of rows) {
    const tick=Math.round((clock-origin)/280896);
    if (tick<2 || tick>256 || tick%2) continue;
    result[tick/2-1][+addr===129?0:1]=+value;
  }
  for (const pair of result) assert.ok(pair.length===2 && pair.every(Number.isInteger) && 0 in pair);
  cases.push({type,axis,constant,velocity,sustain,result});
}
console.log('[\n'+cases.map(test=>JSON.stringify(test)).join(',\n')+'\n]');
