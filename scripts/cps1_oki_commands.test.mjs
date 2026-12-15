// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createOkiCommandReader} from './cps1_oki_commands.mjs';

test('each OKI retains its selected phrase across waits and configuration writes', () => {
  const read = createOkiCommandReader();
  const write = (chipIndex, value, time, register = 0) =>
    read({type:'okim6295-write', chipIndex, value, register}, time, time + 100);
  assert.equal(write(0, 0x8b, 0), null);
  assert.equal(read({type:'wait'}, 1, 101), null);
  assert.equal(write(0, 0x55, 2, 1), null);
  assert.equal(write(1, 0x89, 3), null);
  assert.deepEqual(write(0, 0x91, 4), {sample:4, offset:104, chipIndex:0, kind:'start-request',
    phrase:11, selectSample:0, selectOffset:100, voices:[1, 4], attenuation:1});
  assert.deepEqual(write(1, 0x20, 4).voices, [2]);
  assert.deepEqual(write(0, 0x38, 5), {sample:5, offset:105, chipIndex:0, kind:'stop-request', voices:[1, 2, 3]});
});
