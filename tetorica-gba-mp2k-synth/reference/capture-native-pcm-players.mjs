// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const groups=process.argv[3]==='groups';
const frames=224, ticks=24, lead=480;
const cases=[];
for (const bg of [0,1]) for (const pool of ['spare','full','release']) for (const priority of [1,8,12]) {
  const mode=['players',bg?'fx-first':'bg-first',groups?'pcm-groups':'pcm',pool,priority].join('-');
  const rows=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','12','1',mode],
    {encoding:'utf8'}).trim().split('\n').map(row=>row.split(','));
  const owners=rows.filter(r=>r[1]==='U');
  const origin=Number(owners[0][0]);
  const states=[];
  for (const [clock,,slot,raw,key,pr,level,address] of owners) {
    const tick=Math.round((clock-origin)/280896);
    if (tick>=ticks) continue;
    const player=[0x03000008,0x03000288].indexOf(+address);
    if (+raw) assert.ok(player>=0,mode+' unknown track pointer '+address);
    states.push([tick,+slot,...(+raw?[raw&64?2:1,player,0,+key,+pr,+level]:[0,0,0,0,0,0])]);
  }
  const fifo={};
  for (const side of ['A','B']) {
    const bytes=rows.filter(r=>r[1]==='W' && r[2]===side).slice(lead,lead+frames*ticks).map(r=>Number(r[3])&255);
    assert.equal(bytes.length,frames*ticks);
    fifo[side]=bytes.flatMap((value,i)=>bytes[i-1]!==value?[[i,value]]:[]);
  }
  cases.push({bg,pool,priority,states,fifo});
}
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
