// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {assembleTrack} from './sequencer/assembler.js';
import {Cps1Track} from './sequencer/track.js';

function makeTrack(source, version = '4.25') {
  const options = {version, base: 0x4000};
  return new Cps1Track(assembleTrack(source, options), options);
}

test('assembled phrase repeats with independent instruction and tick stepping', () => {
  for (const version of ['4.25','5.00']) {
    const track = makeTrack('INSTR 2\nGATE 128\nriff:\nNOTE 3, 3\nLOOP 0, 2, riff\nEND', version);
    assert.equal(track.advanceTick(), false);
    track.stepInstruction();
    track.stepInstruction();
    for (const remaining of [2,1,0]) {
      assert.equal(track.stepInstruction().pc, 0x4004);
      assert.equal(track.getState().wait, 12);
      assert.equal(track.getState().gate, 6);
      for (let i = 1; i <= 12; i++) {
        assert.equal(track.stepInstruction(), null);
        assert.equal(track.advanceTick(), true);
        assert.equal(track.getState().gate, Math.max(6-i, 0));
      }
      assert.equal(track.stepInstruction().mnemonic, 'LOOP');
      assert.equal(track.getState().loops[0]?.remaining ?? 0, remaining);
    }
    assert.equal(track.stepInstruction().mnemonic, 'END');
    assert.equal(track.getState().tick, 36);
    assert.equal(track.stepInstruction(), null);
    track.reset();
    assert.equal(track.getState().pc, 0x4000);
    assert.equal(track.getState().instrument, null);
  }
});

test('break on last pass restores flags; one-shot duration overrides persistent table', () => {
  const track = makeTrack('again:\nLOOP_BREAK 2, $20, done\nLOOP 2, 1, again\ndone:\nNEXT_TABLE\nREST 3\nREST 3\nEND','5.02');
  const names = Array.from({length:5}, () => track.stepInstruction().mnemonic);
  assert.deepEqual(names,['LOOP_BREAK','LOOP','LOOP_BREAK','NEXT_TABLE','REST']);
  assert.equal(track.getState().wait,18);
  assert.equal(track.getState().gate,0);
  assert.equal(track.getState().noteFlags,0x20);
  assert.deepEqual(track.getState().loops,[null,null,null,null]);
  for (let i=0; i<18; i++) track.advanceTick();
  track.stepInstruction();
  assert.equal(track.getState().wait,8);
});

test('faults preserve current PC; a zero-wait jump is single-steppable', () => {
  for (const [source, msg] of [['DB $19, 0', /unknown/], ['DB 5, 0', /truncated/]]) {
    const track = makeTrack(source);
    const before = track.getState();
    assert.throws(() => track.stepInstruction(), msg);
    assert.deepEqual(track.getState(),before);
  }
  const track = makeTrack('a:\nGOTO a');
  for (let i=0;i<4;i++) assert.equal(track.stepInstruction().pc,0x4000);
  const outside = makeTrack('GOTO $1234');
  outside.stepInstruction();
  assert.throws(() => outside.stepInstruction(), /1234.*outside/);
});

test('zero duration resumes immediately; conflicting loop slot reports both execution boundary and cause', () => {
  const track = makeTrack('NEXT_TABLE\nREST 1\nGOTO second\nfirst:\nLOOP 0, 1, first\nsecond:\nLOOP 0, 2, first');
  track.stepInstruction();
  track.stepInstruction();
  assert.equal(track.advanceTick(), false);
  track.stepInstruction();
  track.stepInstruction();
  const before = track.getState();
  assert.throws(() => track.stepInstruction(), /4005.*Loop slot already in use/);
  assert.deepEqual(track.getState(), before);
});
