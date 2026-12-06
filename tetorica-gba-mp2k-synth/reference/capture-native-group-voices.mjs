// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const cases=[];
for (const type of [1,2,3,4]) for (const bg of [0,1]) for (const kind of ['mixed','conflict']) {
  for (const priority of kind==='mixed'?[8]:[2,8,12]) {
    const mode=['players',bg?'fx-first':'bg-first','groups',kind,type,priority].join('-');
    const rows=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','16','1',mode],
      {encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim().split('\n').map(r=>r.split(','));
    const first=rows.find(r=>(r[1]==='H' && +r[2]) || (r[1]==='U' && +r[3]));
    assert.ok(first,mode+' missing first active voice');
    const origin=Number(first[0]);
    const states=[],writes=[],fifo={};
    for (const [clock,event,...data] of rows) {
      const tick=Math.round((clock-origin)/280896);
      if (tick<0 || tick>=28) continue;
      if (event==='Q') writes.push([tick,...data.map(Number)]);
      if (event==='H' || event==='U') {
        const pcm=event==='U';
        if (pcm) assert.equal(+data.shift(),0);
        const [raw,key,pr]=data.map(Number);
        const owner=[0x03000008,0x03000288].indexOf(Number(data.at(-1)));
        if (raw) assert.ok(owner>=0,mode);
        const state=raw?[raw&64?2:1,owner,0,key,pr]:[0,0,0,0,0];
        if (pcm) state.push(raw?Number(data[3]):0);
        states.push([tick,event,...state]);
      }
    }
    for (const side of ['A','B']) {
      const bytes=rows.filter(r=>r[1]==='W' && r[2]===side).slice(480,480+28*224).map(r=>Number(r[3])&255);
      assert.equal(bytes.length,28*224);
      fifo[side]=bytes.flatMap((value,i)=>bytes[i-1]!==value?[[i,value]]:[]);
    }
    assert.ok(writes.length && states.some(s=>s[1]==='H' && s[2]));
    cases.push({type,bg,kind,priority,states,writes,fifo});
  }
}
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
