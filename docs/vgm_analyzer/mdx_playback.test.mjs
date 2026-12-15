// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {trackSong} from '../../test/support/x-mdx-score.mjs';
import {prepareMdxPlayback} from '../synth-x-fm2151/mdx-playback.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {createPlaybackEngine,createPlaybackPlayer} from './playback_core.js';
import {getNodePlaybackFactory} from '../../tetorica_src/cli/render.js';
import {extractSamples} from './sample_core.js';

test('PCM8 stereo MDX drives two independent ADPCM outputs in the Analyzer', async () => {
  const end = [0xf1,0];
  const tracks = Array(16).fill(end);
  tracks[0] = [0xe8, ...end];
  const bank = new Uint8Array(768 + 128);
  const table = new DataView(bank.buffer);
  for (const side of [0,1]) {
    tracks[8+side] = [0xfc,side+1,0xfb,15,0xed,4,0x80+side,15,...end];
    const start = 768+64*side;
    table.setUint32(8*side,start);
    table.setUint32(8*side+4,64);
    bank.fill(side ? 0xbc : 0x23,start,start+64);
  }
  const {bytes} = await prepareMdxPlayback(trackSong(tracks,'KIT'),bank);
  const vgm = new Ym2612VGM(bytes);
  assert.ok(vgm.header.okim6258Clock & 0x40000000);
  const engine = await createPlaybackEngine(vgm,{getFactory:getNodePlaybackFactory});
  try {
    const player = createPlaybackPlayer(engine,bytes);
    const left = new Float32Array(2048), right = new Float32Array(2048);
    player.play();
    player.process(left,right,left.length);
    assert.ok(left.some(v=>v!==0) && right.some(v=>v!==0));
    assert.notDeepEqual(left,right);
    const {events} = await extractSamples(bytes);
    assert.deepEqual(new Set(events.map(e=>e.channel)),new Set([1,2]));
  } finally {engine.dispose();}
});
