// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2],capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const master=process.argv[3]==='master';
const modes=master?['control-dry','control-wet','live-dry','live-wet']:['dry','wet','live','late'];
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const silence=hash(Buffer.alloc(224)),cases=[];
for (const mode of modes) {
  const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','32','1',(master?'pcm-master-':'shared-reverb-')+mode],{encoding:'utf8',maxBuffer:16*1024*1024});
  const rows=csv.trim().split('\n').map(line=>line.split(','));
  const edits=rows.filter(row=>row[1]==='D').map(row=>Number(row[2]));
  if (master) assert.deepEqual(edits,mode.startsWith('live')?[0,7,15]:[]);
  else assert.deepEqual(edits,['live','late'].includes(mode)?[0,127,32]:[]);
  const fifo=['A','B'].map(side=>Buffer.from(rows.filter(row=>row[1]==='W' && row[2]===side).map(row=>Number(row[3]))));
  const blocks=Array.from({length:64},(_,tick)=>fifo.map(bytes=>{
    const data=bytes.subarray(480+224*tick,480+224*(tick+1));
    assert.equal(data.length,224);
    return hash(data);
  }));
  assert.ok(blocks.slice(-4).flat().every(x=>x===silence));
  if (master) {
    assert.equal(blocks.slice(18).flat().some(x=>x!==silence),mode.endsWith('wet'));
    assert.ok(blocks[2].some(x=>x!==silence));
  } else assert.equal(blocks.slice(13).flat().some(x=>x!==silence),mode!=='dry');
  cases.push({mode,blocks});
}
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
