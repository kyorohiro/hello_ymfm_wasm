// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const cases=[];
const other=process.argv[3]==='square-noise';
for (const type of other?[1,2,4]:[3]) for (const timing of ['mid','pre']) for (const speed of [8,16]) for (const delay of [0,1,4,12]) for (const gate of ['held','overlap']) {
  const mode=['psg-lfo',type,'delay',speed,delay,gate].join('-')+(timing==='pre'?'-pre':'');
  const csv=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','36','1',mode],{encoding:'utf8'});
  const rows=csv.trim().split('\n').map(line=>line.split(','));
  const trigger=rows.find(([time,op,addr,value])=>+time>500000 && op==='P' && +addr===1 && (+value&128));
  assert.ok(trigger);
  const frames=Array.from({length:48},()=>[]);
  for (const [time,op,addr,value] of rows) {
    const tick=Math.round((time-trigger[0])/280896);
    if (tick<0 || tick>=frames.length) continue;
    if (op==='P') frames[tick].push([0x64,0x6c,0x74,0x7c][type-1]+(+addr),+value);
    if (op==='G' && +addr===[0x63,0x69,0x73,0x79][type-1]) frames[tick].push(+addr,+value);
  }
  assert.ok(frames.at(-1).length || frames.at(-2).length);
  if (type===4 && delay===0) {
    const clocks=new Set();
    for (const writes of frames.slice(1,13)) for (let i=0;i<writes.length;i+=2)
      if (writes[i]===0x7c) clocks.add(writes[i+1]);
    assert.ok(clocks.size>1,'Noise clock must change before the second note');
  }
  cases.push({...(other?{type}:{}),timing,speed,delay,gate,frames:frames.map(frame=>Buffer.from(frame).toString('hex'))});
}
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
