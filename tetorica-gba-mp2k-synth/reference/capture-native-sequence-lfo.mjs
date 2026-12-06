// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {run,originOf,extract} from './native-sequence-trace.mjs';

const cases=[];
for (const group of ['solo','duet']) for (const delay of [0,4]) {
  const rows=run('sequence-lfo-'+group+'-'+delay);
  cases.push({group,delay,...extract(rows,originOf(rows))});
}
assert.ok(cases[0].registers.every(r=>!r.length));
for (const c of cases) assert.deepEqual(c.fifo,cases[0].fifo);
assert.deepEqual(cases[2].registers,cases[3].registers);
assert.deepEqual(cases[2].registers[6].slice(2,6),[108,11,109,7]);
assert.deepEqual(cases[2].registers[16],[108,5,109,7]);
assert.ok(cases[2].registers.slice(17,22).every(r=>!r.length));
console.log(JSON.stringify(cases,null,2));
