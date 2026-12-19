// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

// MAME SF2CE observations for the generated scores, no ROM required.
// See docs/synth-cps1/sequencer/VERIFICATION.md, variable note durations.
const probe=fileURLToPath(new URL('./cps1_bus_probe.mjs',import.meta.url));
const batches=JSON.parse(execFileSync(process.execPath,[probe,'--duration425'],{maxBuffer:4*1024*1024}));
for(const [name,updates,offsets] of [
  ['bus-256-12345678-FM1-2',[3,9,12,24,30,54,57,63],[25770,26560,26940,26608,26795,26771,26946,25377]],
  ['bus-128-1234567-both-2',[6,12,26,33,43,48,64],[42045,43883,42364,42989,42965,42340,42340]],
  ['bus-224-12345678-long',[4,59,168,388,391],[25200,26608,25600,27414,25781]]
]) test('SF2CE variable duration and third OKI offset '+name,()=>{
  const batch=batches.find(b=>b.name===name);
  assert.deepEqual(batch.attackUpdates,updates);
  assert.deepEqual(batch.elapsed.map(events=>events[2]),offsets);
});

test('a new GATE on FM1 preserves the preceding release before retrigger',()=>{
  const batch=batches.find(b=>b.name==='bus-256-12345678-FM1-2');
  const keys=batch.keyUpdates.filter(([update,value])=>update>=24 && update<=56 && (value&7)===0);
  assert.deepEqual(keys,[[24,120],[29,0],[30,0],[30,120],[53,0],[54,0],[54,120],[55,0],[56,0]]);
});
