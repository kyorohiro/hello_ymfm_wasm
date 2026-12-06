// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {extract,originOf,run,update} from './native-sequence-trace.mjs';

const cases=[];
for (const mode of ['control','before','after','ram-before','ram-after','ram-tie','ram-high']) {
  const rows=run('sequence-prio-'+mode), origin=originOf(rows)-2*280896;
  assert.equal(rows.filter(r=>r[1]==='D').length,Number(mode.startsWith('ram-')));
  const {fifo}=extract(rows,origin),status=Array(40).fill(null);
  for (const [clock,event,slot,raw,key,priority,level,address] of rows) {
    if (event!=='U') continue;
    assert.equal(+slot,0);
    const frame=update(+clock,origin);
    if (frame<0 || frame>=40) continue;
    const player=[0x03000008,0x03000288].indexOf(+address);
    if (+raw) assert.ok(player>=0);
    status[frame]=+raw?[(+raw&64)?2:1,player,0,+key,+priority,+level]:[0,0,0,0,0,0];
  }
  let last=[0,0,0,0,0,0];
  const states=status.map(s=>last=s??last);
  assert.equal(states[2][4],({'ram-before':12,'ram-tie':8,'ram-high':2})[mode]??4);
  assert.equal(states[6][3],mode==='ram-before'?48:72);
  assert.equal(states[28][4],({'ram-before':12,'ram-after':12,'ram-tie':8,'ram-high':2})[mode]??4);
  cases.push({mode,states,fifo});
}
for (const c of cases.slice(1,3)) {
  assert.deepEqual(c.states,cases[0].states);
  assert.deepEqual(c.fifo,cases[0].fifo);
}
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
