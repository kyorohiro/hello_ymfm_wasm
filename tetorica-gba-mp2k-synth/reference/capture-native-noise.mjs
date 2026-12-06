// SPDX-License-Identifier: BSD-3-Clause
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const [klonoa,guilty]=process.argv.slice(2);
if (!klonoa || !guilty) throw Error('Pass the local Klonoa and Guilty Gear GSF archives');
const profiles=[];
for (const [archive,track] of [[klonoa,'01b Title.minigsf'],[guilty,'01 Soul Dealer.minigsf']]) {
  function trace(key,width,gate,blocks) {
    const mode='noise-'+key+'-'+Number(width===7)+'-'+gate;
    return execFileSync(process.execPath,[capture,archive,track,String(blocks),'1',mode],
      {encoding:'utf8',maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']})
      .trim().split('\n').map(row=>row.split(','));
  }
  const pitches=Array.from({length:128},(_,key)=>Number(trace(key,15,'short',4)
    .filter(row=>row[1]==='D' && +row[2]===124).at(-1)[3]));
  const cases=[];
  for (const key of [48,56,67,72,84]) for (const width of [7,15]) for (const gate of ['short','env','again']) {
    const rows=trace(key,width,gate,gate==='env'?90:18);
    const base=+rows.find(r=>r[1]==='D' && +r[2]===120)[0];
    const writes=rows.filter(r=>r[1]==='D' && +r[0]>=base)
      .map(r=>[Math.round((r[0]-base)/280896),+r[2],+r[3]]);
    const origin=Math.round(base*48000/16777216);
    const levels=rows.filter(r=>r[1]==='E' && +r[0]>origin).map(r=>[+r[0]-origin,+r[3]]);
    const edges=rows.filter(r=>r[1]==='B').slice(0,40).map(r=>[+r[0]-origin,+r[3]]);
    cases.push({key,width,gate,origin,writes,levels,edges});
  }
  profiles.push({track,pitches,cases});
}
console.log(JSON.stringify(profiles));
