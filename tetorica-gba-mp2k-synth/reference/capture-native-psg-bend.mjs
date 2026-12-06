// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const cases=[];
for (const type of [1,2,3,4]) {
  for (const [key,range] of [[12,12],[24,2],[36,2],[60,2],[67,1],[75,12],[84,12],[96,24],[64,64]]) {
    const mode=['psg-bend',type,key,range].join('-');
    const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','60','1',mode],
      {encoding:'utf8',stdio:['ignore','pipe','inherit']});
    const frames=Array.from({length:135},()=>[]);
    let origin;
    for (const line of csv.trim().split('\n')) {
      const [clock,op,offset,value]=line.split(',');
      if (op!=='P' || +clock<=500000) continue;
      origin??=+clock;
      const tick=Math.round((clock-origin)/280896);
      if (tick<frames.length) frames[tick].push(+offset,+value);
    }
    assert.ok(frames.every(frame=>frame.length>=4));
    cases.push({type,key,range,frames:frames.map(frame=>Buffer.from(frame).toString('hex'))});
  }
}
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
