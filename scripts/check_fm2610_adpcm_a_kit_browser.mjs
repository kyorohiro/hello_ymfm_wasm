// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { writeAdpcmAKit } from '../docs/synth-fm2610/adpcm_a_kit.js';

function makeKit(name, level) {
  return {level, pads: Array.from({length: 6}, (_, i) => ({
    name: name + ' ' + (i + 1),
    bytes: new Uint8Array(256).fill(level + i),
    voice: {volume: (level + i) % 32, left: (level + i) % 2 === 0, right: (level + i) % 2 === 1},
  }))};
}

const browser = await chromium.launch({args: ['--mute-audio']});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(new URL('/synth-fm2610/index.html', process.argv[2] ?? 'http://localhost:8000').href);
  await page.locator('#adpcmATab').click();
  const panel = page.locator('#adpcmAPanel');
  const picker = panel.getByLabel('Saved kits');
  assert(await picker.isDisabled());
  const kits = [makeKit('Bright', 13), makeKit('Dark', 48)];
  const names = ['Bright', 'Dark'];
  const path = name => '/kits/' + name + '.adpcm-a-kit.zip';
  await page.locator('#filesPanel input[type=file]').first().setInputFiles(kits.map((kit, i) => ({
    name: path(names[i]).split('/').pop(), mimeType: 'application/zip', buffer: Buffer.from(writeAdpcmAKit(kit)),
  })));
  await picker.locator('option').nth(2).waitFor({state:'attached'});
  async function recall(name, kit) {
    if (await page.locator('#filesPanel').isVisible()) await page.locator('#filesToggle').click();
    await picker.focus();
    await picker.selectOption(path(name));
    const pads = panel.locator('.fm2610-section-grid section');
    await pads.first().getByText(kit.pads[0].name, {exact:true}).waitFor();
    assert(await page.locator('#filesPanel').isHidden());
    assert.equal(await picker.evaluate(el => el === document.activeElement), false);
    assert.equal(await panel.getByRole('slider', {name:/^ADPCM-A level/}).inputValue(), String(kit.level));
    for (const [i, pad] of kit.pads.entries()) {
      const row = pads.nth(i);
      await row.getByText(pad.name, {exact:true}).waitFor();
      await row.getByRole('button', {name:'A' + (i + 1), exact:true}).click();
      assert.equal(await panel.getByRole('slider', {name:/^Voice level/}).inputValue(), String(pad.voice.volume));
      assert.equal(await panel.getByLabel('Pan left', {exact:true}).isChecked(), pad.voice.left);
      assert.equal(await panel.getByLabel('Pan right', {exact:true}).isChecked(), pad.voice.right);
    }
  }
  await recall('Bright', kits[0]);
  await panel.getByRole('button', {name:'Save Kit…'}).click();
  await page.locator('#fm2610FileName').fill('Stage');
  await page.getByRole('button', {name:'OK', exact:true}).click();
  await picker.locator('option[value="' + path('Stage') + '"]').waitFor({state:'attached'});
  await recall('Dark', kits[1]);
  await recall('Stage', kits[0]);
  assert.deepEqual(errors, []);
  console.log('Saved kits recall six pad assignments, all voice levels and pan gates, and the shared level.');
} finally {
  await browser.close();
}
