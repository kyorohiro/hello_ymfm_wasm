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

test('FM gate expiry links back to each note instance and stays separate from opcode fetches', () => {
  const score = load('TRACK FM8\nriff:\nNOTE 13, 1\nLOOP 0, 1, riff\nEND');
  for (let tick=0; tick<=6; tick++) {
    const frame = score.stepTick();
    if (tick === 2 || tick === 5) {
      assert.deepEqual(frame.instructions, []);
      assert.deepEqual(frame.gateReleases, [
        {slot:'FM8',notePc:0x4019,noteTick:tick-2,write:{register:8,value:7}}
      ]);
    } else assert.deepEqual(frame.gateReleases, []);
  }
});

test('two FM gates can expire together; reset clears outstanding notes', () => {
  const score = load('TRACK FM1\nGATE 128\nNOTE 13, 2\nEND\nTRACK FM7\nGATE 128\nNOTE 14, 2\nEND\nTRACK OKI1\nREST 1\nEND');
  score.stepTick();
  score.stepTick();
  score.reset();
  for(let tick=0;tick<3;tick++) assert.deepEqual(score.stepTick().gateReleases,[]);
  const frame = score.stepTick();
  assert.deepEqual(frame.gateReleases.map(e=>[e.slot,e.write]),[
    ['FM1',{register:8,value:0}],['FM7',{register:8,value:6}]
  ]);
  assert.deepEqual(frame.instructions.map(e=>[e.slot,e.mnemonic]),[['OKI1','END']]);
});

test('zero gates, rests and unpreviewed notes produce no speculative key-off', () => {
  for (const part of ['GATE 0\nNOTE 13, 1','TOGGLE_TIE\nNOTE 13, 1','REST 1','BEND 4\nNOTE 13, 1']) {
    const score = load('TRACK FM2\n'+part+'\nEND');
    while (!score.ended) assert.deepEqual(score.stepTick().gateReleases, []);
  }
});
