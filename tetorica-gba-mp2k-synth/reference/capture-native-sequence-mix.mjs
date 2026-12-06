// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {run,originOf,update,extract} from './native-sequence-trace.mjs';

const cases=[];
for (const mix of ['control','pan','volume','both']) {
  const rows=run('sequence-mix-'+mix),origin=originOf(rows);
  const {registers,fifo}=extract(rows,origin);
  const routeWrites=new Map();
  for (const [clock,kind,address,value] of rows) {
    const frame=update(+clock,origin);
    if (kind==='G' && +address===0x81 && frame>=0 && frame<40) routeWrites.set(frame,+value&0x22);
  }
  let route=0;
  const routes=registers.map((_,frame)=>route=routeWrites.get(frame)??route);
  assert.deepEqual([...routeWrites.keys()],[4,...(['pan','both'].includes(mix)?[6]:[]),
    ...(['volume','both'].includes(mix)?[10]:[])]);
  cases.push({mix,registers,routes,fifo});
}
const [control,pan,volume,both]=cases;
assert.deepEqual(both.fifo.slice(0,6),control.fifo.slice(0,6));
assert.notDeepEqual(pan.fifo[6],control.fifo[6]);
assert.deepEqual(both.fifo.slice(6,10),pan.fifo.slice(6,10));
assert.notDeepEqual(volume.fifo[10],control.fifo[10]);
assert.notDeepEqual(both.fifo[10],pan.fifo[10]);
console.log(JSON.stringify(cases,null,2));
