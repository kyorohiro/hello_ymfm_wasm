// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {assembleSong} from './sequencer/assembler.js';
import {Cps1Score} from './sequencer/score.js';

function load(source) {
  const options = {version:'4.25', base:0x4000};
  return Cps1Score.fromBinary(assembleSong(source,options),options);
}

test('neutral CH2 note reproduces the three pitch/key bytes observed in the VGM window', () => {
  const frame = load('TRACK FM2\nOCTAVE 3\nNOTE 4, 1\nEND\nTRACK OKI2\nNOTE 4, 1\nEND').stepTick();
  assert.equal(frame.instructions[1].pc,0x401b);
  assert.deepEqual(frame.instructions[1].fmPreview.writes, [
    {register:0x29,value:0x32},{register:0x31,value:0},{register:0x08,value:0x79}
  ]);
  assert.equal(frame.instructions[0].fmPreview,undefined);
  assert.equal(frame.instructions[2].fmPreview,undefined);
});

test('each note uses current local and score-global transpose in slot order', () => {
  const score = load('TRACK FM1\nGLOBAL_TRANSPOSE $FF\nEND\nTRACK FM8\nOCTAVE 1\nTRANSPOSE 1\nNOTE 1, 1\nEND');
  const frame = score.stepTick();
  assert.deepEqual(frame.instructions.at(-1).fmPreview.writes, [
    {register:0x2f,value:0x0e},{register:0x37,value:0},{register:8,value:0x7f}
  ]);
  score.reset();
  assert.deepEqual(score.stepTick(),frame);
});

test('unresolved notes report why the preview is omitted, and leave score execution running', () => {
  for (const source of ['NOTE 1, 1','BEND 4\nNOTE 13, 1','PORTAMENTO 1\nNOTE 13, 1','TOGGLE_TIE\nNOTE 13, 1']) {
    const frame = load('TRACK FM1\n'+source+'\nEND').stepTick();
    assert.equal(frame.fault,null);
    assert.ok(frame.instructions.at(-1).fmPreview.reason);
    assert.equal(frame.instructions.at(-1).fmPreview.writes,undefined);
  }
});
