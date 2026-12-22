// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {disassembleTrack, formatInstruction} from './sequencer/disassembler.js';

const list = (data, version = '4.25', base = 0x4000) =>
  disassembleTrack(Uint8Array.from(data), {version, base});

test('original phrase and packed notes cover all 224 pitch/duration combinations', () => {
  assert.deepEqual(list([8,0,0x61,0x60,0x17]).map(formatInstruction), [
    '$4000  08 00        INSTR $00', '$4002  61           NOTE $01, 3',
    '$4003  60           REST 3', '$4004  17           END'
  ]);
  for (let duration = 1; duration <= 7; duration++) {
    for (let pitch = 0; pitch <= 31; pitch++) {
      const [row] = list([duration * 32 + pitch]);
      assert.equal(row.mnemonic, pitch ? 'NOTE' : 'REST');
      assert.equal(row.operands.at(-1), String(duration));
      if (pitch) assert.equal(parseInt(row.operands[0].slice(1), 16), pitch);
    }
  }
});

test('control widths, preserved unknowns, and truncated prefixes', () => {
  const widths = [1,1,1,1,2,3,2,2,2,2,2,2,2,2,4,4,4,4,4,4,4,4,3,1,2,2,2,2,2,2,2,2];
  for (const version of ['3.50','4.25','5.00','5.02']) {
    for (const [op, defaultWidth] of widths.entries()) {
      const width = !version.startsWith('5.') && op>=0x1b ? 1 : defaultWidth;
      const data = [op, ...Array(width - 1).fill(0x80)];
      const [row, next] = list([...data, 0x17], version);
      assert.deepEqual(row.bytes, data);
      assert.equal(next.pc, 0x4000 + width);
      assert.equal(row.status, width===1 && op>=0x1b ? 'unknown' : 'decoded');
      for (let length = 1; length < width; length++) {
        const prefix = data.slice(0, length);
        const [tail] = list(prefix, version);
        assert.equal(tail.status, 'truncated');
        assert.deepEqual(tail.bytes, prefix);
      }
    }
  }
  assert.deepEqual(list([5,0x12,0x34])[0].operands, ['$1234']);
});

test('revision selects branch encoding, width and following PC', () => {
  const bytes = [0x0e, 2, 3, 0x17];
  for (const version of ['2.00','3.50','4.25']) {
    const [row] = list(bytes, version);
    assert.equal(row.target, 0x0317);
    assert.equal(row.bytes.length, 4);
  }
  for (const version of ['5.00','5.02']) {
    const [row, end] = list([...bytes,0x17], version);
    assert.equal(row.target, 0x431b);
    assert.equal(end.pc, 0x4004);
    assert.equal(list(bytes.slice(0,3),version)[0].status,'truncated');
    for (let slot = 0; slot < 4; slot++) {
      const [loop] = list([0x0e + slot, 3, 0xff, 0xfc], version);
      assert.deepEqual(loop.operands, [String(slot), '$03', '$4000']);
      const [brk] = list([0x12 + slot, 0x20, 0, 2], version);
      assert.deepEqual(brk.operands, [String(slot), '$20', '$4006']);
    }
    assert.equal(list([0x16,0xff,0xfd], version)[0].target, 0x4000);
  }
  assert.equal(list([0x16,0xff,0xfd])[0].target, 0xfffd);
  assert.equal(list([0x15,0,0x12,0x34])[0].target, 0x1234);
});

test('empty, out-of-slice target, address bounds and unsupported revisions', () => {
  assert.deepEqual(list([]), []);
  assert.equal(list([0x16,0,1], '5.00', 0xfffd)[0].target, 1);
  assert.throws(() => list([0,0], '4.25', 0xffff), RangeError);
  assert.throws(() => list([0], '1.00'), RangeError);
});
