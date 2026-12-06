// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {run,originOf,extract} from './native-sequence-trace.mjs';

const cases=[];
for (const source of ['pitched','fixed']) {
  for (const change of ['control','live','implicit']) {
    const rows=run('sequence-bend-'+source+'-'+change);
    cases.push({source,change,...extract(rows,originOf(rows))});
  }
}
const [control,live,implicit,fixed,fixedLive,fixedImplicit]=cases;
for (const [explicit,initial] of [[live,implicit],[fixedLive,fixedImplicit]]) {
  assert.deepEqual(explicit.registers,initial.registers);
  assert.deepEqual(explicit.fifo,initial.fifo);
}
assert.deepEqual(fixedLive.fifo,fixed.fifo);
assert.deepEqual(control.fifo.slice(0,6),live.fifo.slice(0,6));
assert.notDeepEqual(control.fifo[6],live.fifo[6]);
assert.deepEqual(fixedLive.registers,live.registers);
assert.deepEqual(live.registers.flatMap((r,i)=>r.length?[i]:[]),[4,6,10,14,18]);
console.log(JSON.stringify(cases,null,2));
