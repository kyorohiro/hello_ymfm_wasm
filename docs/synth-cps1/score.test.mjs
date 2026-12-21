// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {assembleTrack} from './sequencer/assembler.js';
import {Cps1Score} from './sequencer/score.js';

function part(slot, source, base, version) {
  return {slot, base, bytes: assembleTrack(source, {version, base})};
}

test('FM and OKI traces share tick zero, coincide again after waits, then end separately', () => {
  for (const version of ['4.25', '5.00']) {
    const fm = part('FM2', 'INSTR 1\nriff:\nNOTE 3, 1\nLOOP 0, 1, riff\nEND', 0x4000, version);
    const oki = part('OKI1', 'REST 2\nNOTE 1, 1\nEND', 0x5000, version);
    const score = new Cps1Score([oki, fm], {version});
    const trace = [];
    for (let i = 0; i <= 9; i++) {
      const {tick, instructions, fault} = score.stepTick();
      assert.equal(tick, i);
      assert.equal(fault, null);
      for (const row of instructions) trace.push([tick,row.slot,row.mnemonic,row.pc]);
    }
    const endPC = version === '4.25' ? 0x4007 : 0x4006;
    assert.deepEqual(trace, version==='4.25' ? [
      [0,'OKI1','REST',0x5000], [0,'FM2','INSTR',0x4000], [0,'FM2','NOTE',0x4002],
      [3,'FM2','LOOP',0x4003], [3,'FM2','NOTE',0x4002],
      [6,'OKI1','NOTE',0x5001], [6,'FM2','LOOP',0x4003], [6,'FM2','END',endPC],
      [9,'OKI1','END',0x5002]
    ] : [
      [0,'FM2','INSTR',0x4000], [0,'FM2','NOTE',0x4002], [0,'OKI1','REST',0x5000],
      [3,'FM2','LOOP',0x4003], [3,'FM2','NOTE',0x4002],
      [6,'FM2','LOOP',0x4003], [6,'FM2','END',endPC], [6,'OKI1','NOTE',0x5001],
      [9,'OKI1','END',0x5002]
    ]);
    assert.equal(score.stepTick(), null);
    const state = score.getState();
    assert.equal(state.ended, true);
    assert.equal(state.tracks.FM2.tick, 6);
    assert.equal(state.tracks.OKI1.tick, 9);
    score.reset();
    assert.equal(score.stepTick().instructions.length, 3);
  }
});

test('fault preserves the partial tick, prevents silent replay and reset rewinds', () => {
  const version = '5.02';
  const tracks = [
    part('FM1','REST 1',0,version),
    part('OKI4','spin:\nGOTO spin',0x8000,version)
  ];
  const score = new Cps1Score(tracks, {version,maxInstructionsPerTick:3});
  const result = score.stepTick();
  assert.deepEqual(result.instructions.map(x => x.slot), ['FM1','OKI4','OKI4']);
  assert.equal(result.fault.slot,'OKI4');
  assert.equal(result.fault.pc,0x8000);
  assert.equal(score.stepTick(), null);
  score.reset();
  assert.deepEqual(score.stepTick(), result);
  const bad = new Cps1Score([part('FM8','DB $1B, 0',0x1234,'3.50')], {version:'3.50'});
  assert.match(bad.stepTick().fault.message,/1234.*unknown/);
});

test('validates slots and permits a completed tick exactly at its instruction limit', () => {
  const version = '4.25';
  const fm = part('FM8','END',0,version);
  assert.throws(() => new Cps1Score([fm,fm],{version}), /duplicate/);
  assert.throws(() => new Cps1Score([{...fm,slot:'OKI5'}],{version}), /slot/);
  assert.throws(() => new Cps1Score([],{version}), /tracks/);
  assert.equal(new Cps1Score([fm],{version,maxInstructionsPerTick:1}).stepTick().fault,null);
});

test('switching step size preserves the tick budget and fault PC',()=>{
  const version='4.25';
  const score=new Cps1Score([part('FM1','spin:\nGOTO spin',0x4019,version)],
    {version,maxInstructionsPerTick:3});
  assert.equal(score.stepInstruction().tickComplete,false);
  assert.equal(score.stepInstruction().tick,0);
  const rest=score.stepTick();
  assert.equal(rest.tick,0);
  assert.equal(rest.instructions.length,1);
  assert.equal(rest.fault.pc,0x4019);
  assert.equal(score.stepInstruction(),null);
  score.reset();
  assert.equal(score.stepTick().instructions.length,3);
});

test('LOOP zero skips its target on 2.00 but always branches on 4.25 within the tick budget',()=>{
  for(const version of ['2.00','4.25']){
    const track=part('FM1','again:\nLOOP 0, 0, again\nEND',0x8100,version);
    const frame=new Cps1Score([track],{version,maxInstructionsPerTick:4}).stepTick();
    if(version==='2.00'){
      assert.equal(frame.fault,null);
      assert.equal(frame.instructions[0].fetchCount,2);
      assert.equal(frame.instructions[1].mnemonic,'END');
    }else{
      assert.equal(frame.fault.pc,0x8100);
      assert.deepEqual(frame.instructions.map(r=>r.pc),Array(4).fill(0x8100));
    }
  }
});
