// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {openGsfRenderer} from '../docs/vgm_analyzer/gsf/renderer.js';

// Original ROM-boot reference. Timer 0 clocks FIFO A at 32768 Hz. DMA1
// streams a centered, full-level signed PCM8 sine into both speakers.
export async function measureAnalyzerGba(targetAmplitude) {
  const pcmOffset = 0x100;
  const rom = new Uint8Array(32768);
  const words = [
    0xe28f0010, // ADD r0, pc, #16 (address/value pairs below)
    0xe8b00006, // LDMIA r0!, {r1,r2}
    0xe3510000, // CMP r1, #0
    0x15812000, // STRNE r2, [r1]
    0x1afffffb, // BNE to LDMIA
    0xeafffffe, // Spin after the sentinel.
    0x04000084, 0x80,
    0x04000080, 0x03040000,
    0x040000bc, 0x08000000 + pcmOffset,
    0x040000c0, 0x040000a0,
    0x040000c4, 0xb6400004,
    0x04000100, 0x0080fe00,
  ];
  // After the last write, leave DMA and timer running without touching I/O.
  words.push(0,0);
  const view = new DataView(rom.buffer);
  words.forEach((word,i) => view.setUint32(4*i,word,true));
  for (let i=pcmOffset; i<rom.length; ++i) {
    rom[i] = Math.round(127*Math.sin(2*Math.PI*440*(i-pcmOffset)/32768));
  }
  const wasm = new URL('../docs/vgm_analyzer/gsf/skyemu-gsf.wasm',import.meta.url);
  const module = await WebAssembly.compile(await readFile(wasm));
  const renderer = await openGsfRenderer('',{rom,tags:new Map()},module);
  renderer.skip(6*2048);
  let amplitude = 0, crossings = 0, previous = 0;
  for (let block=0; block<6; ++block) {
    const {left,right} = renderer.process();
    assert.deepEqual(left,right);
    for (const sample of left) {
      if (sample > 0 && previous <= 0) ++crossings;
      previous = sample;
    }
    amplitude += (Math.max(...left)-Math.min(...left))/2;
  }
  assert.ok(Math.abs(crossings*48000/(6*2048)-440)<5,'Expected a centered 440 Hz GBA reference');
  const gain = Number((targetAmplitude/(amplitude/6)).toFixed(6));
  assert.ok(gain > 0 && gain <= 4.8);
  return gain;
}
