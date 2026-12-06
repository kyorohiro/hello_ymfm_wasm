// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {run,originOf,update,extract,hash} from './native-sequence-trace.mjs';
const bass=run('player-clocks-bg'),origin=originOf(bass);
const effectRows=run('player-clocks-fx'), combinedRows=run('player-clocks-both');
const bassStates=rows=>rows.filter(r=>r[1]==='U').map(([clock,,...state])=>[update(+clock,origin),...state]);
assert.deepEqual(bassStates(combinedRows),bassStates(bass));
assert.deepEqual(bassStates(effectRows),[]);
const bg=extract(bass,origin), fx=extract(effectRows,origin), both=extract(combinedRows,origin);
assert.deepEqual(both.registers,fx.registers);
assert.deepEqual(both.fifo,bg.fifo);
assert.ok(bg.registers.every(r=>r.length===0));
assert.ok(fx.fifo.flat().every(h=>h===hash(Buffer.alloc(224))));
const bassRelease=update(+bass.find(r=>r[1]==='U' && (+r[3]&64))[0],origin);
assert.equal(bassRelease,15);
assert.deepEqual(both.registers.flatMap((r,i)=>r.length?[i]:[]),[6,10,14,17]);
console.log(JSON.stringify({bassRelease,...both},null,2));
