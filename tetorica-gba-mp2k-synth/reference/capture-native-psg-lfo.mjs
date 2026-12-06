// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const cases=[];
for (const type of [1,2,3,4]) {
  for (const [speed,depth] of [[8,4],[17,32],[64,63]]) for (const gate of ['hold','gap']) {
    const mode=['psg-lfo',type,speed,depth,gate].join('-');
    const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','36','1',mode],
      {encoding:'utf8',stdio:['ignore','pipe','inherit']});
    const frames=Array.from({length:64},()=>[]);
    let origin;
    for (const line of csv.trim().split('\n')) {
      const [clock,op,offset,value]=line.split(',');
      if (op!=='P' || +clock<=500000) continue;
      origin??=+clock;
      const tick=Math.round((clock-origin)/280896);
      if (tick<frames.length) frames[tick].push(+offset,+value);
    }
    assert.ok(frames[0].length && frames[12].length && frames.slice(51).some(frame=>frame.length));
    cases.push({type,speed,depth,gate,frames:frames.map(frame=>Buffer.from(frame).toString('hex'))});
  }
}
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
