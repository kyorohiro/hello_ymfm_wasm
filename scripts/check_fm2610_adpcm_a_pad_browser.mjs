// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const origin = process.argv[2] ?? 'http://localhost:8000';
const rom = Buffer.alloc(512, 0x27);
const block = Buffer.alloc(15);
block.set([0x67, 0x66, 0x82]);
block.writeUInt32LE(rom.length + 8, 3);
block.writeUInt32LE(rom.length, 7);
const commands = Buffer.from([0x59,1,35, 0x59,9,0x93, 0x59,0x21,1, 0x59,0,2,
  ...Array(8).fill([0x61,0x44,0xac]).flat(),0x66]);
const vgm = Buffer.concat([Buffer.alloc(256), block, rom, commands]);
vgm.write('Vgm ');
for (const [offset,value] of [[4,vgm.length-4],[8,0x171],[0x18,8*44100],[0x34,256-0x34],[0x4c,8000000]]) {
  vgm.writeUInt32LE(value,offset);
}

const browser = await chromium.launch({args:['--mute-audio']});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(new URL('/synth-fm2610/index.html', origin).href);
  await page.locator('#vgmInput').setInputFiles({name:'pad-capture.vgm',mimeType:'application/octet-stream',buffer:vgm});
  await page.locator('#adpcmATab').click();
  await page.locator('#songPlay').click();
  await page.waitForFunction(() => Number(document.querySelector('#songSeek').value) > 0.1);
  await page.locator('#songPause').click();
  const panel = page.locator('#adpcmAPanel');
  const pads = panel.locator('.fm2610-section-grid section');
  await pads.nth(1).getByRole('button',{name:'A2',exact:true}).click();
  const before = await pads.allTextContents();
  const level = await panel.getByRole('slider',{name:/^ADPCM-A level/}).inputValue();
  await panel.getByRole('button',{name:'Save CH…'}).click();
  await page.locator('#fm2610FileName').fill('Captured hit');
  await page.getByRole('button',{name:'OK',exact:true}).click();
  await panel.getByLabel('Saved pads').locator('option[value="/samples/Captured hit.adpcm-a-pad.zip"]').waitFor({state:'attached'});
  await pads.nth(4).getByRole('button',{name:'A5',exact:true}).click();
  await page.locator('[data-file-path="/samples/Captured hit.adpcm-a-pad.zip"]').click();
  await page.waitForFunction(() => document.querySelector('#adpcmAPanel [aria-label="ADPCM-A sample settings"] input[type=range]')?.value === '19');
  assert.equal(await panel.getByLabel('Pan left',{exact:true}).isChecked(), true);
  assert.equal(await panel.getByLabel('Pan right',{exact:true}).isChecked(), false);
  assert.equal(await panel.getByRole('slider',{name:/^ADPCM-A level/}).inputValue(), level);
  const after = await pads.allTextContents();
  for (const channel of [0,1,2,3,5]) assert.equal(after[channel], before[channel]);
  await page.locator('#adpcmAAuditionPlay').click();
  await page.locator('#adpcmAAuditionStop').click();
  assert.deepEqual(errors, []);
  console.log('Paused VGM A2 saved and recalled on A5 with its voice settings; other pads and shared level preserved.');
} finally {
  await browser.close();
}
