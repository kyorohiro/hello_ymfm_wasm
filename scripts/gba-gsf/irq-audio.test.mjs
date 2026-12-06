// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {openGsfRenderer} from '../../docs/vgm_analyzer/gsf/renderer.js';

test('a ROM-boot driver can start a 440 Hz tone from its VBlank interrupt', async () => {
  // Original ARM7 test cartridge. Only the interrupt handler touches audio.
  const words = [
    0xe59f0064, 0xe59f1064, 0xe5801000,             // Install handler at [0x03007ffc].
    0xe3a00301, 0xe3a01008, 0xe1c010b4,             // Enable VBlank in DISPSTAT.
    0xe2802c02, 0xe3a01001, 0xe1c210b0, 0xe1c210b8, // IE = IME = 1.
    0xef020000, 0xeafffffd,                         // Repeat BIOS Halt.
    0xe3a00301, 0xe3a01080, 0xe1c018b4,             // IRQ: power on the sound unit.
    0xe59f1030, 0xe1c018b0,                         // Route square 1 to both sides.
    0xe59f102c, 0xe1c016b2, 0xe59f1028, 0xe1c016b4, // Set duty/volume and trigger.
    0xe2802c02, 0xe3a01000, 0xe1c210b0,             // Disable further interrupts.
    0xe3a01001, 0xe1c210b2, 0xe12fff1e,             // Acknowledge VBlank and return.
    0x03007ffc, 0x08000030, 0x1177, 0xf080, 0x86d6,
  ];
  const rom = new Uint8Array(1024);
  const view = new DataView(rom.buffer);
  words.forEach((word,index) => view.setUint32(index*4,word,true));
  const wasm = new URL('../../docs/vgm_analyzer/gsf/skyemu-gsf.wasm',import.meta.url);
  const module = await WebAssembly.compile(await readFile(wasm));
  const renderer = await openGsfRenderer('',{rom,tags:new Map()},module);
  renderer.skip(4800);
  renderer.setMix(0,1); // A PSG-only cartridge must still sound with Direct Sound muted.
  let rising = 0, previous = 0;
  for (let block = 0; block < 12; ++block) {
    for (const sample of renderer.process().left) {
      if (sample > 0 && previous <= 0) ++rising;
      previous = sample;
    }
  }
  renderer.setMix(1,0);
  renderer.skip(16384); // Drain queued samples and the output filter tail.
  assert.ok(renderer.process().left.every(sample=>Math.abs(sample)<0.001));
  const hz = rising * 48000 / (12*2048);
  assert.ok(Math.abs(hz - 440) < 3, 'Expected 440 Hz, measured ' + hz);
});
