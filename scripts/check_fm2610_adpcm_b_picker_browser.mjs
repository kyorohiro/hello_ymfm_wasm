// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({args: ['--mute-audio']});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(new URL('/synth-fm2610/index.html', process.argv[2] ?? 'http://localhost:8000').href);
  await page.locator('#adpcmBTab').click();
  const panel = page.locator('#adpcmBPanel');
  const picker = panel.getByLabel('Saved samples');
  const repeat = panel.getByLabel('Repeat', {exact: true});
  const right = panel.getByLabel('Right', {exact: true});
  assert(await picker.isDisabled());
  await repeat.check();
  await right.uncheck();

  async function save(name) {
    await panel.getByRole('button', {name: 'Save sample…'}).click();
    await page.locator('#fm2610FileName').fill(name);
    await page.getByRole('button', {name: 'OK', exact: true}).click();
    const path = '/samples/' + name + '.adpcm-b-sample.zip';
    await picker.locator('option[value="' + path + '"]').waitFor({state: 'attached'});
    return path;
  }
  const saved = await save('Repeated pluck');
  await save('Working copy');
  await panel.getByRole('button', {name: 'Reset to pluck'}).click();
  assert.equal(await repeat.isChecked(), false);
  await page.locator('#filesToggle').click();
  assert(await page.locator('#filesPanel').isHidden());
  await picker.focus();
  await picker.selectOption(saved);
  await page.waitForFunction(() => document.querySelector('#adpcmBPanel').textContent.includes('Built-in pluck') &&
    [...document.querySelectorAll('#adpcmBPanel label')].find(el => el.textContent.trim() === 'Repeat')?.querySelector('input')?.checked);
  assert.equal(await right.isChecked(), false);
  assert.equal(await picker.evaluate(el => el === document.activeElement), false);

  await page.evaluate(() => {
    window.sampleWrites = [];
    const send = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function(message, ...args) {
      for (const item of Array.isArray(message) ? message : [message]) {
        if (item?.type === 'write' && item.port === 0) window.sampleWrites.push([item.register, item.value]);
      }
      return send.call(this, message, ...args);
    };
  });
  const rootKey = page.locator('button.key').filter({has: page.getByText('G3', {exact: true})}).first();
  const key = await rootKey.getAttribute('data-key');
  async function play() {
    await page.evaluate(() => { window.sampleWrites.length = 0; });
    await page.keyboard.down(key);
    await page.waitForFunction(() => window.sampleWrites.some(([r,v]) => r === 0x10 && v === 0xb0));
    const writes = new Map(await page.evaluate(() => window.sampleWrites));
    await page.keyboard.up(key);
    return writes.get(0x19) + 256 * writes.get(0x1a);
  }
  const root = await play();
  await page.locator('#octaveUp').click();
  const octave = await play();
  assert.equal(root, Math.round(12000 * 144 * 65536 / 8000000));
  assert(Math.abs(octave - 2 * root) <= 1);
  assert.deepEqual(errors, []);
  console.log('ADPCM-B sample recalled with Files closed, repeat and pan restored, keyboard Delta-N:', root, octave);
} finally {
  await browser.close();
}
