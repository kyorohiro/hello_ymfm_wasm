// SPDX-License-Identifier: BSD-3-Clause
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const [klonoa,guilty]=process.argv.slice(2);
if (!klonoa || !guilty) throw Error('Pass the local Klonoa and Guilty Gear GSF archives');
const cases=[];
for (const [archive,track,frames,lead] of [[klonoa,'01b Title.minigsf',224,480],[guilty,'01 Soul Dealer.minigsf',96,224]]) {
  const rows=execFileSync(process.execPath,[capture,archive,track,'16','2','mixed-track-switch'],
    {encoding:'utf8',maxBuffer:16*1024*1024}).trim().split('\n').map(row=>row.split(','));
  const first=rows.findIndex(r=>r[1]==='Q' && +r[2]===104);
  if (first<0) throw Error('Missing first Square 2 note');
  const origin=Number(rows[first][0]);
  const writes=rows.slice(first).filter(r=>r[1]==='Q').map(r=>[r[0]-origin,+r[2],+r[3]]);
  const fifo={};
  for (const side of ['A','B']) {
    const data=rows.filter(r=>r[1]==='W' && r[2]===side);
    // Preserve CPU clocks and stream positions at each byte transition, including startup.
    const changes=data.flatMap(([clock,,,value],i)=>!i || data[i-1][3]!==value?[[i,clock-origin,+value]]:[]);
    fifo[side]={length:data.length,changes};
  }
  cases.push({track,frames,lead,origin,writes,fifo});
}
console.log(JSON.stringify(cases,null,2));
