// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {captureTrace} from './trace.mjs';

const archive=process.argv[2],track='01b Title.minigsf';
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const cases=[];
for (const kind of ['low','drum','fixed','root','wave']) {
  const mode='transpose-'+kind;
  const trace=captureTrace(archive,track,1,mode,18);
  const frames=Array.from({length:40},(_,tick)=>['A','B'].map(side=>{
    const start=480+tick*224;
    const block=trace[side].slice(start,start+224);
    assert.equal(block.length,224);
    return createHash('sha256').update(Buffer.from(block.map(e=>e.value))).digest('hex');
  }));
  const entry={kind,frames};
  if (kind==='wave') {
    const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
    const csv=execFileSync(process.execPath,[capture,archive,track,'18','1',mode+'-regs'],{encoding:'utf8'});
    let origin;
    entry.pitch=Array.from({length:frames.length},()=>[]);
    for (const line of csv.trim().split('\n')) {
      const [clock,event,offset,value]=line.split(',');
      if (event!=='P' || +clock<=500000) continue;
      origin??=+clock;
      const tick=Math.round((clock-origin)/280896);
      if (tick<frames.length) entry.pitch[tick].push(0x74+(+offset),+value);
    }
    assert.ok(entry.pitch[0].includes(0x75));
  }
  cases.push(entry);
}
console.log(JSON.stringify(cases));
