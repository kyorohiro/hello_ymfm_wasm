// SPDX-License-Identifier: BSD-3-Clause
// Compare real stereo worklet output across seeks in an MDX at least 18 seconds long.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {prepareMdxPlayback} from '../docs/synth-x-fm2151/mdx-playback.js';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';

const [mdx, pdx] = process.argv.slice(2);
if (!mdx) throw Error('Usage: node scripts/check_x_mdx_seek.mjs song.mdx [bank.pdx]');
const {bytes, repeat} = await prepareMdxPlayback(await readFile(mdx), pdx && await readFile(pdx));
const {header} = new Ym2612VGM(bytes);
assert(header.totalSamples >= 18 * 44100, 'The comparison requires 18 seconds of music');
const stereoPcm8 = Boolean(header.okim6258Clock & 0x40000000);
header.okim6258Clock &= ~0x40000000;

const rate = 48000, quantum = 128;
globalThis.sampleRate = rate;
let SongProcessor;
globalThis.registerProcessor = (_, processor) => { SongProcessor = processor; };
let onReady, onError;
const ready = new Promise((resolve, reject) => { onReady = resolve; onError = reject; });
globalThis.AudioWorkletProcessor = class {
  port = {postMessage(message) {
    if (message.ready) onReady();
    if (message.error) onError(Error(message.error));
  }};
};
await import('../docs/synth-x-fm2151/song-worklet.js');
const wasm = chip => readFile(new URL('../docs/generated/' + chip + '_wasm.wasm', import.meta.url));
const processor = new SongProcessor({processorOptions: {
  bytes, repeat, header, stereoPcm8, levels: [0.7, 0.7],
  fmBinary: header.ym2151Clock && await wasm('ym2151'),
  pcmBinary: header.okim6258Clock && await wasm('okim6258'),
}});

function render(hash) {
  const channels = [new Float32Array(quantum), new Float32Array(quantum)];
  assert(processor.process([], [channels]), 'Playback stopped before the requested frame');
  if (hash) for (const channel of channels) hash.update(channel);
  return channels;
}
function audiblePreview() {
  let audible = false;
  for (let i = 0; i < 32; i++) {
    const channels = render();
    audible ||= channels.some(channel => channel.some(sample => Math.abs(sample) > 1e-5));
  }
  return audible;
}
function nextSecond() {
  const hash = createHash('sha256');
  for (let i = 0; i < rate / quantum; i++) render(hash);
  return hash.digest('hex');
}
try {
  await ready;
  const reference = new Map();
  for (const second of [7, 12, 17]) {
    while (processor.frames < second * rate) render();
    reference.set(second, nextSecond());
  }
  for (const second of [12, 7, 17]) {
    const backward = processor.frames > second * rate;
    processor.port.onmessage({data: {seek: second, seekId: second, paused: false}});
    if (backward) assert(processor.frames > 0 && processor.frames <= second * rate,
      'Expected to restore a saved checkpoint');
    while (processor.seek) render();
    assert.equal(processor.frames, second * rate);
    assert.equal(nextSecond(), reference.get(second), 'PCM mismatch at ' + second + ' s');
  }
  const send = data => processor.port.onmessage({data});
  let pcmPreviews = 0;
  for (const second of [12, 7, 17]) {
    send({paused: true});
    send({seek: second, seekId: second, paused: true});
    while (processor.seek) render();
    assert(processor.paused);
    assert.equal(processor.frames, second * rate);
    // Exercise the same preview messages as the keyboard. Resume while the
    // preview is sounding so restoration cannot rely on receiving key-off.
    const hasSample = Boolean(processor.previewPcm?.bytes.length);
    if (hasSample) {
      send({preview: {sample: 'play'}});
      assert(audiblePreview(), 'Expected audible PCM preview at ' + second + ' s');
      if (processor.fm) send({preview: {sample: 'stop'}});
      pcmPreviews++;
    }
    if (processor.fm) {
      send({preview: {write: [0x20, 0xc7]}}); // CH1, stereo, four carriers
      send({preview: {write: [0x28, 0x4a]}});
      send({preview: {write: [0x60, 0]}});
      send({preview: {write: [0x80, 31]}});
      send({preview: {write: [8, 0x78]}});
      assert(audiblePreview(), 'Expected audible FM preview at ' + second + ' s');
    }
    assert.equal(processor.frames, second * rate, 'Preview advanced the song');
    send({paused: false});
    assert.equal(nextSecond(), reference.get(second), 'Resume mismatch at ' + second + ' s');
  }
  console.log(mdx + ' matched continuous playback after seek and paused audition at 12, 7 and 17 seconds'
    + ' (' + pcmPreviews + ' PCM previews)');
} finally {
  processor.dispose();
}
