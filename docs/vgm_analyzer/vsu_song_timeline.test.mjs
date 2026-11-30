// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {analyzeVsuTimeline, analyzeVsuNotes} from './vsu_song_timeline.js';

test('VSU timeline preserves held CH5 sweep and signed modulation, retriggers, short gates and noise', async () => {
  const bytes = await readFile(new URL('../synth-vsu/vsu.wasm', import.meta.url));
  const {instance} = await WebAssembly.instantiate(bytes);
  const writes = Uint32Array.of(
    0,0x508,128, 0,0x514,0x40, 0,0x51c,0x1f, 0,0x500,128,
    200,0x500,0, 201,0x280,0xc0, 201,0x284,64,
    201,0x514,0x70, 201,0x500,128, 600,0x540,128, 601,0x540,0,
    700,0x500,0
  );
  const {columns,min,max,attacks} = analyzeVsuTimeline(instance.exports,{writes,durationTicks:1000});
  const i = 4 * columns;
  assert.equal(min[i],128);
  assert.equal(min[i+90],130);
  assert.equal(max[i+200],-1);
  assert.equal(min[i+250],64);
  assert.equal(min[i+300],192);
  assert.equal(max[i+700],-1);
  assert.deepEqual([...attacks.slice(i,i+columns)].reduce((a,v,k)=>v?[...a,k]:a,[]),[0,201]);
  assert.equal(max[5*columns+600],0);
  assert.equal(max[5*columns+601],-1);
});

test('sheet uses one onset pitch for a held sweep and separates same-pitch retriggers', async () => {
  const {instance} = await WebAssembly.instantiate(await readFile(new URL('../synth-vsu/vsu.wasm', import.meta.url)));
  const plan = {durationTicks:22050, writes:Uint32Array.of(
    0,0x508,128, 0,0x514,0x40, 0,0x51c,0x11, 0,0x500,128,
    5513,0x500,0, 11025,0x508,128, 11025,0x500,128, 16538,0x500,128
  )};
  const result = analyzeVsuNotes(instance.exports, plan, undefined, {onsetsOnly:true});
  const gates = result.channels[4].notes;
  assert.deepEqual(gates.map(n=>[n.start,n.end]),[[0,5513],[11025,16538],[16538,22050]]);
  assert.equal(gates[0].midi,gates[1].midi);
  assert.ok(analyzeVsuNotes(instance.exports,plan).channels[4].notes.length > gates.length);
});
