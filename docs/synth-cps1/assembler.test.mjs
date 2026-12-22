// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {assembleTrack} from './sequencer/assembler.js';
import {disassembleTrack, formatSource} from './sequencer/disassembler.js';

const assemble = (text, version = '4.25', base = 0x4000) =>
  Array.from(assembleTrack(text, {version, base}));

test('labelled phrase resolves absolute and end-relative loops and forward breaks', () => {
  const text = 'TRACK FM1\nriff:\n instr $00\n NOTE $01, 3 ;; attack\n' +
    'LOOP_BREAK 0, $20, done\n REST 3\n LOOP 0, 2, riff\ndone:\n END';
  assert.deepEqual(assemble(text), [8,0,0x61,0x12,0x20,0x40,0x0c,0x60,0x0e,2,0x40,0,0x17]);
  assert.deepEqual(assemble(text,'5.00'), [8,0,0x61,0x12,0x20,0,5,0x60,0x0e,2,255,244,0x17]);
});

test('lossless source for every opcode, including unknowns, incomplete tails and long loops', () => {
  for (const version of ['2.00','3.50','4.25','5.00','5.02']) {
    for (let opcode = 0; opcode < 256; opcode++) {
      for (const tail of [[], [2], [2,3], [2,0xff,0xfc]]) {
        const bytes = [opcode, ...tail];
        const rows = disassembleTrack(Uint8Array.from(bytes), {version, base:0x4000});
        const source = rows.map(row => formatSource(row, version)).join('\n');
        assert.deepEqual(assemble(source, version), bytes);
      }
    }
  }
});

test('malformed source reports its line and branch encoding limits', () => {
  for (const line of ['NOTE 0, 2','REST 8','DB $100','END 1','INSTR','GOTO missing',
    'LOOP 0, 1, $10000','TEMPO $10000','GOTO $zz','foo: bar',
    'TRACK FM9','DB 0,','UNKNOWN 0']) {
    assert.throws(() => assemble(';; intro\n' + line, '5.00'), /Line 2:/);
  }
  assert.throws(() => assemble('a:\na:'), /duplicate label/);
  assert.throws(() => assemble('DB 0,0','5.00',65535), /address space/);
  assert.deepEqual(assemble('GOTO $0000','5.02',65533), [0x16,0,0]);
  assert.deepEqual(assemble('LOOP 0, 1, $4005','5.00'), [0x0e,1,0,1]);
  assert.deepEqual(assemble('LOOP 0, 1, $3000','5.00'), [0x0e,1,0xef,0xfc]);
  assert.deepEqual(assemble('LOOP.L 0, 2, $3F00','5.02'), [0x0e,2,0xfe,0xfc]);
});
