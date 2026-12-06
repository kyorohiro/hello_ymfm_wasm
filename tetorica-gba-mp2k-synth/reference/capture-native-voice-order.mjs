// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {run,originOf,update,extract} from './native-sequence-trace.mjs';

const cases=[];
for (const order of ['before','after']) {
  const rows=run('voice-order-'+order), origin=originOf(rows);
  const {fifo,registers}=extract(rows,origin);
  const releases=new Map();
  for (const [clock,kind,,state,key] of rows) {
    if (kind==='U' && (+state&64) && !releases.has(+key)) releases.set(+key,update(+clock,origin));
  }
  assert.deepEqual([...releases],order==='before'?[[48,8]]:[[48,8],[72,12]]);
  assert.deepEqual(registers.flatMap((r,i)=>r.length?[i]:[]),order==='before'?[4,10,16]:[10,16]);
  cases.push({order,pcmReleases:[...releases],fifo,registers});
}
console.log(JSON.stringify(cases,null,2));
