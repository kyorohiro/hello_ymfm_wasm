// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {assembleSong} from './sequencer/assembler.js';
import {eventsForTick} from './sequencer/dispatch.js';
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
  for (const source of ['NOTE 1, 1','PORTAMENTO 1\nNOTE 13, 1','TOGGLE_TIE\nNOTE 13, 1']) {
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
  for (const part of ['GATE 0\nNOTE 13, 1','TOGGLE_TIE\nNOTE 13, 1','REST 1']) {
    const score = load('TRACK FM2\n'+part+'\nEND');
    while (!score.ended) assert.deepEqual(score.stepTick().gateReleases, []);
  }
});

test('4.25 bends use signed KF steps at attack, carry into KC and ignore low bits', () => {
  for (const [raw,kc,kf] of [[0,0x10,0],[3,0x10,0],[4,0x10,4],[127,0x10,124],
    [128,0x0e,128],[252,0x0e,252],[255,0x0e,252]]) {
    const rows = load('TRACK FM8\nOCTAVE 1\nBEND '+raw+'\nNOTE 2, 1\nEND').stepTick().instructions;
    assert.equal(rows[1].fmPreview,undefined);
    assert.deepEqual(rows[2].fmPreview.writes,[{register:47,value:kc},{register:55,value:kf},{register:8,value:127}]);
  }
});

test('held bend ends at gate release and does not leak to other tracks or after reset', () => {
  const score = load('TRACK FM1\nBEND 8\nNOTE 13, 1\nBEND 4\nEND\nTRACK FM2\nBEND 128\nEND');
  const first = score.stepTick();
  assert.equal(first.instructions.at(-2).fmPreview,undefined);
  score.stepTick();
  assert.equal(score.stepTick().gateReleases.length,1);
  assert.equal(score.stepTick().instructions[0].fmPreview,undefined);
  score.reset();
  assert.deepEqual(score.stepTick(),first);
});

test('out-of-range held bend keeps the last valid base and other revisions retain their preview limits', () => {
  const score=load('TRACK FM1\nGATE 0\nNOTE 2, 1\nBEND 128\nREST 1\nBEND 0\nREST 1\nEND');
  const initial=score.stepTick().instructions.at(-1).fmPreview.writes;
  score.stepTick(); score.stepTick();
  assert.equal(score.stepTick().instructions[0].fmPreview.reason,'Outside preview pitch range');
  score.stepTick(); score.stepTick();
  assert.deepEqual(score.stepTick().instructions[0].fmPreview.writes,initial.slice(0,2));
  for (const version of ['2.00','3.50','5.00','5.02']) {
    const options={version,base:0x4000};
    const image=assembleSong('TRACK FM1\nBEND 4\nNOTE 13, 1\nEND',options);
    assert.ok(Cps1Score.fromBinary(image,options).stepTick().instructions[1].fmPreview.reason);
  }
});

test('gate expiry precedes a simultaneous attack on a different track',()=>{
  const score=load('TRACK FM1\nGATE 128\nNOTE 13, 2\nEND\nTRACK FM2\nREST 1\nNOTE 14, 1\nEND');
  for(let i=0;i<3;i++) score.stepTick();
  const frame=score.stepTick();
  assert.equal(frame.tick,3);
  assert.deepEqual(frame.gateReleases.map(e=>e.write),[{register:8,value:0}]);
  const keys=eventsForTick(frame).flatMap(row=>row.fmPreview?.writes??[]).filter(w=>w.register===8);
  assert.deepEqual(keys.map(w=>w.value),[0,121]);
});

test('tie suppresses preview through the following note, then normal key timing returns',()=>{
  for(const pitch of [13,14]){
    const score=load('TRACK FM1\nTOGGLE_TIE\nNOTE 13, 1\nTOGGLE_TIE\nNOTE '+pitch+', 1\nNOTE 13, 1\nEND');
    const keys=[];
    while(!score.ended){
      const frame=score.stepTick();
      for(const e of frame.gateReleases) keys.push([frame.tick,e.write.value]);
      for(const row of frame.instructions)
        for(const w of row.fmPreview?.writes??[]) if(w.register===8) keys.push([frame.tick,w.value]);
    }
    assert.deepEqual(keys,[[6,120],[8,0]]);
  }
});

test('all 256 bend bytes agree at attack and while held across the octave boundary',()=>{
  for(let raw=0;raw<256;raw++){
    const score=load(`TRACK FM1\nGATE 0\nBEND ${raw}\nNOTE 14, 1\nBEND ${raw}\nEND`);
    const attack=score.stepTick().instructions.at(-1).fmPreview.writes;
    score.stepTick();
    score.stepTick();
    const held=score.stepTick().instructions[0].fmPreview.writes;
    assert.deepEqual(held,[{register:40,value:raw<128?16:14},{register:48,value:raw&252}]);
    assert.deepEqual(attack,[...held,{register:8,value:120}]);
  }
});
