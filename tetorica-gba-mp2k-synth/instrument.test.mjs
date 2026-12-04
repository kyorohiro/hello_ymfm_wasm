// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {Mp2kInstrument} from './instrument.mjs';

test('FIFO and allocation are independent of host block size', () => {
  function play(block) {
    const chip = new Mp2kInstrument();
    const a = new Int8Array(8192), b = new Int8Array(a.length);
    let position = 0;
    function until(end) {
      while (position < end) {
        const next = Math.min(end,position+block);
        chip.render(a.subarray(position,next),b.subarray(position,next));
        position = next;
      }
    }
    for (let i=0;i<8;i++) chip.noteOn(i,0,60+i);
    until(957);
    chip.noteOn(8,0,72);
    until(1350);
    assert.equal(chip.slots[7].id,8);
    chip.noteOff(7); // Stale key-up must not silence the replacement.
    chip.noteOff(1);
    until(1701);
    assert.equal(chip.slots[7].releasing,false);
    assert.equal(chip.slots[1].releasing,true);
    chip.noteOn(9,0,74,1);
    until(2001);
    assert.equal(chip.slots[1].id,9);
    until(8192);
    assert.ok(a.some(Boolean) && b.some(Boolean));
    return [a,b];
  }
  const expected = play(8192);
  for (const size of [1,127,224,317]) assert.deepEqual(play(size),expected);
});
