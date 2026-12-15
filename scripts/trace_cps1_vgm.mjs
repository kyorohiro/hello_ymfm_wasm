// SPDX-License-Identifier: BSD-3-Clause
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {createOkiCommandReader} from './cps1_oki_commands.mjs';
import {inspectSong} from '../docs/synth-cps1/vgm.js';

const [file, from, until] = process.argv.slice(2);
const start = Number(from), end = Number(until);
if (!file || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start)
  throw Error('Usage: node scripts/trace_cps1_vgm.mjs song.vgz startSample endSampleExclusive');

const input = readFileSync(file);
const bytes = input[0] === 0x1f && input[1] === 0x8b ? gunzipSync(input) : input;
inspectSong(bytes);
const parser = new Ym2612VGM(bytes);
const writes = [];
const okiCommands = [];
const readOki = createOkiCommandReader();
let sample = 0, loopSample = null;
while (!parser.ended) {
  const offset = parser.position;
  if (offset === parser.header.loopOffset) loopSample = sample;
  const event = parser.step();
  if (event.type === 'wait') sample += event.samples;
  const command = readOki(event, sample, offset);
  if (sample < start || sample >= end) continue;
  if (command) okiCommands.push(command);
  if (event.type === 'ym2151-write' || event.type === 'okim6295-write') {
    const chip = event.type === 'ym2151-write' ? 'YM2151' : 'MSM6295';
    writes.push({sample, offset, chip, register:event.register, value:event.value});
  }
}
const sha256 = data => createHash('sha256').update(data).digest('hex');
console.log(JSON.stringify({
  vgmSha256:sha256(bytes), timebaseHz:44100, start, endExclusive:end,
  loopSample, endSample:sample, writesSha256:sha256(JSON.stringify(writes)), writes, okiCommands
}, null, 2));
