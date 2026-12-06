// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {extract,originOf,run,update} from './native-sequence-trace.mjs';

const cases=[];
for (const source of ['pitched','fixed']) for (const direction of ['control','up','down']) {
  const rows=run('sequence-transpose-'+source+'-'+direction),origin=originOf(rows);
  const release=rows.find(r=>r[1]==='U' && +r[4]===48 && (+r[3]&64));
  assert.ok(release);
  assert.equal(update(+release[0],origin),14);
  const {registers,fifo}=extract(rows,origin);
  assert.deepEqual(registers.flatMap((r,i)=>r.length?[i]:[]),direction==='control'?[4,20]:[4,6,10,20]);
  cases.push({source,direction,registers,fifo});
}
const [base,up,down,fixed,fixedUp,fixedDown]=cases;
for (const [pitched,constant] of [[up,fixedUp],[down,fixedDown]]) {
  assert.deepEqual(constant.fifo,fixed.fifo);
  assert.deepEqual(pitched.registers,constant.registers);
  assert.deepEqual(pitched.fifo.slice(0,6),base.fifo.slice(0,6));
  assert.notDeepEqual(pitched.fifo[6],base.fifo[6]);
}
console.log(JSON.stringify(cases,null,2));
