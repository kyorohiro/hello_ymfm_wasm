// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createNesVoiceCursor} from './nes_voice_view.js';

function cursor(name) {
  return createNesVoiceCursor(readFileSync(new URL('../../test/fixtures/' + name + '.vgm', import.meta.url)));
}

test('NES exposes pulse controls and leaves unwritten DMC controls unknown', () => {
  const view = cursor('nes-tone');
  assert.equal(view.hasFds, false);
  const start = view.read(0, false);
  assert.equal(start.channels[0].period, 253);
  assert.equal(start.channels[0].preset.pulse.duty, 0.5);
  assert.equal(start.knownRegisters[18], 0);
  assert.equal(view.read(100, false), start);
});

test('FDS Wave RAM and fixed gain follow the audible frame across a backward seek', () => {
  const view = cursor('fds-tone');
  assert.equal(view.hasFds, true);
  const start = view.read(0, false);
  assert.ok(start.waveComplete);
  assert.equal(start.channels[5].preset.fds.wave[1], 35);
  assert.equal(start.channels[5].preset.fds.volume, 32);
  assert.equal(view.read(22050, false).channels[5].preset.fds.volume, 0);
  assert.equal(view.read(22049, false).channels[5].preset.fds.volume, 32);
});
