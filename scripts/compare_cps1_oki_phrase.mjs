// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {createOkiCommandReader} from './cps1_oki_commands.mjs';
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';

const [path, argument] = process.argv.slice(2);
const phrase = Number(argument);
if (!path || !Number.isInteger(phrase) || phrase < 1 || phrase > 127) {
  throw Error('Usage: node scripts/compare_cps1_oki_phrase.mjs song.vgz phraseNumber');
}

// Use an original one-entry bank to exercise the same NOTE path as the editor.
const options = {version:'4.25', base:0x4000, okiInstrumentTable:Uint8Array.of(128, phrase, 0, 0)};
const score = assembleSong('TRACK OKI1\nINSTR 0\nNOTE 1, 1\nEND', options);
const preview = Cps1Score.fromBinary(score, options).stepTick().instructions.at(-1).okiPreview;
const input = readFileSync(path);
const bytes = input[0] === 0x1f && input[1] === 0x8b ? gunzipSync(input) : input;
const parser = new Ym2612VGM(bytes);
const read = createOkiCommandReader();
const groups = new Map();
let sample = 0;
while (!parser.ended) {
  const offset = parser.position;
  const event = parser.step();
  const request = read(event, sample, offset);
  if (event.type === 'wait') sample += event.samples;
  if (request?.kind !== 'start-request' || request.phrase !== phrase) continue;
  // B8 aa dd stores the port value at offset + 2, including when the two
  // writes were separated by waits or by traffic for another chip.
  if (bytes[request.selectOffset + 2] !== preview.selectByte) throw Error('Phrase select mismatch');
  const key = request.chipIndex + '/' + event.value;
  if (!groups.has(key)) groups.set(key, {chip:request.chipIndex, select:preview.selectByte,
    start:event.value, voices:request.voices, attenuation:request.attenuation, firstSample:sample, count:0});
  groups.get(key).count++;
}
console.log(JSON.stringify({sha256:createHash('sha256').update(bytes).digest('hex'),
  phrase, requests:[...groups.values()]}, null, 2));
