// SPDX-License-Identifier: BSD-3-Clause
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const [klonoa,guilty,mode='mixed-track-switch']=process.argv.slice(2);
if (!klonoa || !guilty) throw Error('Pass the local Klonoa and Guilty Gear GSF archives');
if (!['mixed-track-switch','mixed-track-wave'].includes(mode)) throw Error('Unknown track stimulus');
const wave=mode==='mixed-track-wave';
const cases=[];
for (const [archive,track,frames,lead] of [[klonoa,'01b Title.minigsf',224,480],[guilty,'01 Soul Dealer.minigsf',96,224]]) {
  const rows=execFileSync(process.execPath,[capture,archive,track,'16','2',mode],
    {encoding:'utf8',maxBuffer:16*1024*1024}).trim().split('\n').map(row=>row.split(','));
  const first=rows.findIndex(r=>r[1]==='Q' && (wave ? +r[2]===96 && +r[3]===0x4b : +r[2]===104));
  if (first<0) throw Error('Missing first square note');
  const origin=Number(rows[first][0]);
  const writes=rows.slice(first).filter(r=>r[1]==='Q').map(r=>[r[0]-origin,+r[2],+r[3]]);
  const fifo={};
  for (const side of ['A','B']) {
    const data=rows.filter(r=>r[1]==='W' && r[2]===side);
    // Preserve CPU clocks and stream positions at each byte transition, including startup.
    const changes=data.flatMap(([clock,,,value],i)=>!i || data[i-1][3]!==value?[[i,clock-origin,+value]]:[]);
    fifo[side]={length:data.length,changes};
  }
  const result={track,frames,lead,origin,writes,fifo};
  if (wave) result.sweep=rows.filter(r=>r[1]==='F' && +r[0]>=Math.floor(origin*48000/16777216) &&
    +r[0]<(origin+12*280896)*48000/16777216).map(r=>[+r[0],+r[3]]);
  cases.push(result);
}
console.log(JSON.stringify(cases,null,2));
