import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {GenesisAudioEngine} from '../js/genesisaudioengine.js';
import nuked from '../generated/nuked_opn2_wasm.js';
import psg from '../generated/segapsg_wasm.js';

test('dense writes to the disabled DAC preserve held FM audio sample for sample', async () => {
  const wasm = name => readFile(new URL('../generated/' + name + '_wasm.wasm', import.meta.url));
  const engine = await GenesisAudioEngine.create({
    ym2612ModuleFactory: nuked, ym2612ModuleOptions: {wasmBinary: await wasm('nuked_opn2')},
    segaPsgModuleFactory: psg, segaPsgModuleOptions: {wasmBinary: await wasm('segapsg')}
  });
  function render(withWrites) {
    engine.reset();
    for (const [reg, value] of [[0x30, 1], [0x50, 31], [0xb0, 7], [0xb4, 0xc0],
      [0xa4, 0x22], [0xa0, 0x69], [0x28, 0x10]]) engine.writeYm2612(0, reg, value);
    engine.processFrames(128);
    const samples = [];
    for (let i = 0; i < 1024; i++) {
      if (withWrites) engine.writeYm2612(0, 0x2a, i & 255);
      samples.push(...engine.processFrames(6).left);
    }
    return samples;
  }
  try {
    const reference = render(false);
    assert.ok(Math.max(...reference) - Math.min(...reference) > 0.01);
    assert.deepEqual(render(true), reference);
  } finally { engine.dispose(); }
});
