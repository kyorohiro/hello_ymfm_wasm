// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
export const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export function run(mode) {
  return execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','20','1',mode],
    {encoding:'utf8',maxBuffer:8*1024*1024}).trim().split('\n').map(line=>line.split(','));
}
export const originOf=rows=>Number(rows.find(r=>r[1]==='U' && +r[3]!==0)[0]);
export const update=(clock,origin)=>Math.round((clock-origin)/280896);
export function extract(rows,origin) {
  const registers=Array.from({length:40},()=>[]);
  for (const [clock,kind,address,value] of rows) {
    const i=update(Number(clock),origin);
    if (kind==='Q' && i>=0 && i<40) registers[i].push(+address,+value);
  }
  const sides=['A','B'].map(side=>Buffer.from(rows.filter(r=>r[1]==='W' && r[2]===side).map(r=>+r[3])));
  const fifo=registers.map((_,i)=>sides.map(side=>{
    const block=side.subarray(480+i*224,480+(i+1)*224);
    assert.equal(block.length,224);
    return hash(block);
  }));
  return {registers,fifo};
}
