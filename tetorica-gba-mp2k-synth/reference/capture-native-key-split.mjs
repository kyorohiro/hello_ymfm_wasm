// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {captureTrace} from './trace.mjs';

const archive=process.argv[2],track='01b Title.minigsf';
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const cases=[];
for (const name of ['low-first','wave-first','high-first','low-reverse','wave-reverse','high-reverse','boundary-run','pcm-tail']) {
  const mode='regions-'+name;
  const fifo=captureTrace(archive,track,1,mode,16);
  const frames=Array.from({length:38},(_,tick)=>['A','B'].map(side=>{
    const block=fifo[side].slice(480+tick*224,480+(tick+1)*224);
    assert.equal(block.length,224);
    return createHash('sha256').update(Buffer.from(block.map(e=>e.value))).digest('hex');
  }));
  const csv=execFileSync(process.execPath,[capture,archive,track,'16','1',mode+'-levels'],{encoding:'utf8'});
  const writes=Array.from({length:38},()=>[]);
  const rows=csv.trim().split('\n').map(line=>line.split(','));
  const first=rows.find(([clock,event,addr])=>event==='W' && +addr===144 && +clock>500000);
  assert.ok(first);
  const waveStart=name==='boundary-run'?8:0;
  for (const [clock,event,addr,value] of rows) {
    const tick=waveStart+Math.round((clock-first[0])/280896);
    if (tick>=0 && tick<writes.length && event==='W' && [112,115,116,117].includes(+addr))
      writes[tick].push(+addr,+value);
  }
  cases.push({name,frames,writes});
}
console.log(JSON.stringify(cases));
