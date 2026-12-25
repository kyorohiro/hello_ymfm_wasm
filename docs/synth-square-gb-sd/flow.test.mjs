// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {traceFlow} from './flow.js';

const run=(...data)=>traceFlow(Uint8Array.from(data),0x5000);
test('EB breaks before E2 with counter intact on the final iteration',()=>{
  const {reason,rows}=run(0xe3,3,0xbf,0xeb,1,10,80,0xe2,2,80,0xff);
  assert.equal(reason,'END');
  assert.deepEqual(rows.map(r=>r.pc-0x5000),[0,2,3,7,2,3,7,2,3,10]);
  assert.deepEqual(rows.filter(r=>r.op===0xeb).map(r=>r.counter),[3,2,1]);
  assert.equal(rows.at(-1).call,13);
  assert.equal(rows.at(-1).counter,1);
});
test('E3 overwrites and E2 wraps zero to 255 before branching',()=>{
  const {rows}=run(0xe3,2,0xe3,0,0xbf,0xe2,4,80,0xff);
  assert.equal(rows[3].counter,255);
  assert.equal(rows.filter(r=>r.op===0xbf).length,256);
  assert.equal(rows.at(-1).counter,0);
  assert.equal(rows.at(-1).call,1025);
});
test('E1 uses absolute little-endian addresses and limits repeated execution',()=>{
  assert.deepEqual(run(0xe1,4,80,0,0xff).rows.map(r=>r.pc),[0x5000,0x5004]);
  assert.equal(run(0xe1,0,80).reason,'Repeated state');
  assert.equal(run(0xcf,0xe1,0,80).rows.length,4);
  assert.throws(()=>run(0xe1,0,79),/outside/);
  assert.throws(()=>run(0xeb,0),/outside/);
  assert.throws(()=>run(0xe7,128),/Unsupported/);
  assert.throws(()=>traceFlow(Uint8Array.of(255,255),65535));
});
