// SPDX-License-Identifier: BSD-3-Clause
// Emit synthetic AKLE observations for the standalone Native SDK parity test.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const archive = process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF ZIP path');
const capture = fileURLToPath(new URL('./capture.mjs',import.meta.url));
const cases = [];
for (const square of [1,2]) {
  for (const [key,duty,adsr,gate] of [
    ...[48,60,72].flatMap(k => [0,1,2,3].map(d => [k,d,[0,0,15,0],8])),
    [60,2,[2,3,8,2],96], [60,2,[2,0,6,1],8], [60,1,[0,2,5,4],96]
  ]) {
    const envelope = adsr.some((v,i) => v !== [0,0,15,0][i]);
    const mode = 'square'+square+'-'+key+'-'+duty+
      (envelope ? '-env-'+adsr.join('-')+'-'+(gate===8?'short':'long') : '');
    const rows = execFileSync(process.execPath,[capture,archive,'01b Title.minigsf',
      envelope?'100':'28','1',mode],{encoding:'utf8',stdio:['ignore','pipe','pipe']})
      .trim().split('\n').map(l => l.split(','));
    const start = rows.find(r => r[1]==='Q' && +r[2]===(square===1?0:8));
    const writes = rows.filter(r => r[1]==='Q' && +r[0]>=+start[0])
      .map(([clock,,addr,value]) => [Math.round((clock-start[0])/280896),+addr,+value]);
    const edges = rows.filter(r => r[1]===(square===1?'Y':'U'));
    const signs = envelope ? [] : edges.map(([pos,,,sign]) => [+pos-edges[0][0],+sign]);
    cases.push({square,key,duty,adsr,gate,writes,edges:signs});
  }
}
console.log(JSON.stringify(cases));
