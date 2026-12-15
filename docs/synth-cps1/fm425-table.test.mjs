// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import factory from '../generated/ym2151_wasm.js';
import {Ym2151} from '../js/ym2151.js';
import {demoFm425, fm425Patch, readFm425Table} from './sequencer/fm-audition.js';
import {Cps1Score} from './sequencer/score.js';
import {assembleSong} from './sequencer/assembler.js';

const source = 'TRACK FM1\nINSTR 0\nNOTE 13, 1\nINSTR 1\nNOTE 13, 1\nEND';
const options = {version:'4.25', base:0x4000, fmInstrumentTable:demoFm425};

test('two table entries change the YM2151 output for the same pitch on FM1', async () => {
  const score = Cps1Score.fromBinary(assembleSong(source, options), options);
  const module = await factory({wasmBinary:readFileSync(new URL('../generated/ym2151_wasm.wasm',import.meta.url))});
  const renders = [], pitches = [];
  for (let tick = 0; tick <= 3; tick++) {
    const rows = score.stepTick().instructions;
    if (!rows.length) continue;
    const [instrument,note] = rows;
    assert.equal(instrument.fmPatch.algorithm, tick === 0 ? 7 : 4);
    assert.equal(instrument.fmPatch.feedback, tick === 0 ? 0 : 4);
    pitches.push(note.fmPreview.writes);
    const chip = await Ym2151.create({moduleFactory:async () => module});
    try {
      for (const {register,value} of [...instrument.fmPatch.writes,...note.fmPreview.writes]) {
        chip.write(0,register); chip.write(1,value);
      }
      const pcm = chip.generateStereo(8192).left;
      assert.ok(pcm.some(v => v !== 0));
      renders.push(pcm.slice());
    } finally { chip.dispose(); }
  }
  assert.deepEqual(pitches[0],pitches[1]);
  assert.ok(renders[0].some((v,i) => v !== renders[1][i]));
});

test('4.25 table boundaries and per-operator register addressing', () => {
  for (const length of [0,39,41,5160]) assert.throws(() => readFm425Table(new Uint8Array(length)));
  const full = new Uint8Array(5120).fill(1);
  assert.equal(readFm425Table(full).length,128);
  full.fill(0,40,80);
  assert.equal(readFm425Table(full).length,1);
  assert.throws(() => readFm425Table(new Uint8Array(40)));
  const record = readFm425Table(demoFm425)[1];
  record[10] = 0x72;
  record[8] = 127;
  record[22] = 0x43;
  const regs = new Map(fm425Patch(3,record).writes.map(w => [w.register,w.value]));
  assert.equal(regs.get(0x23),0xe4);
  assert.equal(regs.get(0x63),4); // modulator wraps (16+2-13+127)
  assert.equal(regs.get(0x53),0x43);
  record[5] = 7;
  assert.equal(fm425Patch(3,record).writes.find(w => w.register===0x63).value,127);
  assert.throws(() => new Cps1Score([{slot:'FM1',bytes:Uint8Array.of(0x17)}], {...options,version:'5.00'}));
});

test('signed instrument transpose follows the selected FM entry', () => {
  const bank = demoFm425.slice();
  bank[40] = 0xf4; // -12 semitones
  const text = source.replaceAll('NOTE 13', 'NOTE 25');
  const score = Cps1Score.fromBinary(assembleSong(text,options), {...options,fmInstrumentTable:bank});
  const first = score.stepTick().instructions[1].fmPreview.writes;
  score.stepTick(); score.stepTick();
  const second = score.stepTick().instructions[1].fmPreview.writes;
  assert.equal(first[0].value - second[0].value, 16);
  assert.deepEqual(first.slice(1),second.slice(1));
});
