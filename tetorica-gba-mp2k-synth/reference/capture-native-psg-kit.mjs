// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2],capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const cases=[];
for (const type of [1,2,3,4]) {
  const pitch=[0x64,0x6c,0x74,0x7c][type-1];
  for (const variant of ['neutral','stereo','reverse','hold']) {
    const mode='native-psg-kit-'+type+'-'+variant;
    const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','16','1',mode],{encoding:'utf8'});
    const rows=csv.trim().split('\n').map(row=>row.split(','));
    const origin=Number(rows.find(([clock,op,addr])=>+clock>500000 && op==='G' && +addr===129)[0]);
    assert.ok(rows.some(([sample,op])=>op==='S' && +sample>(origin+32*280896)*48000/16777216));
    const frames=Array.from({length:32},()=>({route:null,writes:[]}));
    let route=0;
    for (const [clock,op,addr,value] of rows) {
      const tick=Math.round((clock-origin)/280896);
      if (tick<0 || tick>=frames.length) continue;
      if (op==='G' && +addr===129) frames[tick].route=+value;
      else if (op==='G' || op==='P') frames[tick].writes.push(op==='P'?pitch+Number(addr):Number(addr),+value);
    }
    for (const frame of frames) {
      route=frame.route ?? route;
      frame.route=route;
    }
    cases.push({type,variant,frames});
  }
  const [neutral,stereo,reverse,hold]=cases.slice(-4);
  assert.deepEqual(stereo.frames,hold.frames);
  assert.deepEqual([neutral,stereo,reverse].map(c=>c.frames[0].route),[17,16,1].map(x=>x<<(type-1)));
  assert.equal(stereo.frames[4].route,1<<(type-1));
}
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
