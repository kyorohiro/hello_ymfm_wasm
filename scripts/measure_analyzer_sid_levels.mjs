// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {SID_PLAYER_BALANCE} from '../docs/sid-player/audio.js';
import {RsidPlayerCore} from '../docs/sid-player/rsid_core.js';
import {Sid8580PlayerCore} from '../docs/sid-player/core8580.js';
import {createSidReferenceFixture} from '../docs/sid-player/demos/fixture.mjs';

const binary = path => readFile(new URL('../docs/generated/' + path, import.meta.url));

export async function measureAnalyzerSidLevels(targetAmplitude) {
  const gains = {};
  for (const model of ['6581', '8580']) {
    const {bytes} = createSidReferenceFixture('tone');
    // One A4 triangle, full sustain and chip volume, filter disabled.
    for (let i = 126; i + 4 < bytes.length; i++) {
      if (bytes[i] !== 0xa9 || bytes[i+2] !== 0x8d || bytes[i+4] !== 0xd4) continue;
      if (bytes[i+3] === 6) bytes[i+1] = 0xf0;
      if (bytes[i+3] === 24) bytes[i+1] = 15;
    }
    if (model === '8580') new DataView(bytes.buffer).setUint16(118,0x24);
    const sampleRate = 48000;
    const core = model === '6581'
      ? await RsidPlayerCore.create({sampleRate, wasmBinary:await binary('sid-analyzer/6581.wasm')})
      : await Sid8580PlayerCore.create({sampleRate, endpointBinary:await binary('sid-analyzer/8580.wasm'),
        machineBinary:await binary('sid8580-machine/sid8580-machine.wasm')});
    try {
      core.load(bytes,{subtune:1,vbiBackend:'c64',model});
      for (let i=0;i<12;i++) core.render(2048);
      const pcm = core.render(4096);
      const amplitude = (Math.max(...pcm)-Math.min(...pcm))*SID_PLAYER_BALANCE/2;
      const gain = Number((targetAmplitude/amplitude).toFixed(6));
      assert.ok(gain > 0 && gain <= 4.8);
      gains['sid'+model] = gain;
    } finally {core.dispose();}
  }
  return gains;
}
