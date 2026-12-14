// SPDX-License-Identifier: BSD-3-Clause
// Supply a song longer than 18 seconds, followed by its PDX if required.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, webkit} from 'playwright';

const files = process.argv.slice(2);
assert.ok(files.length, 'Expected a song path');
const root = fileURLToPath(new URL('../docs/', import.meta.url));
const types = {'.html':'text/html', '.js':'text/javascript', '.wasm':'application/wasm', '.css':'text/css'};
const server = createServer(async (req, res) => {
  try {
    const file = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    assert.ok(file.startsWith(resolve(root) + sep));
    const bytes = await readFile(file);
    res.writeHead(200, {'Content-Type':types[extname(file)] || 'application/octet-stream'}).end(bytes);
  } catch { res.writeHead(404).end(); }
});
await new Promise((done, reject) => server.once('error', reject).listen(0, '127.0.0.1', done));
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto('http://127.0.0.1:' + server.address().port + '/synth-x-fm2151/index.html');
      await page.locator('#songFile').setInputFiles(files);
      await page.locator('#playSong').click();
      await page.waitForFunction(() => !pauseSong.disabled && Number(songSeek.max) > 18);
      await page.locator('#pauseSong').click();
      await page.waitForFunction(() => playSong.textContent === 'Resume' && !playSong.disabled);
      const scrub = values => page.locator('#songSeek').evaluate((slider, values) => {
        for (const value of values) {
          if (slider.disabled) throw Error('Slider disabled during scrub');
          slider.value = value;
          slider.dispatchEvent(new Event('input'));
          slider.dispatchEvent(new Event('change'));
        }
      }, values);
      await scrub([17, 7, 12]);
      await page.waitForFunction(() => !playSong.disabled && playSong.textContent === 'Resume' && Number(songSeek.value) === 12);
      const before = await page.locator('#songTime').textContent();
      await page.locator('#songSeek').evaluate(slider => {
        slider.value = 4;
        slider.dispatchEvent(new Event('input'));
        slider.dispatchEvent(new Event('pointercancel'));
      });
      assert.equal(await page.locator('#songSeek').inputValue(), '12');
      assert.equal(await page.locator('#songTime').textContent(), before);
      await page.locator('#playSong').click();
      await page.waitForFunction(() => !pauseSong.disabled);
      await scrub([17, 7]);
      await page.waitForFunction(() => !pauseSong.disabled && Number(songSeek.value) >= 7 && Number(songSeek.value) < 9);
      await page.evaluate(() => {
        songSeek.value = 17;
        songSeek.dispatchEvent(new Event('change'));
        stopSong.click();
      });
      assert.equal(await page.locator('#songSeek').inputValue(), '0');
      assert.equal(await page.locator('#songTime').textContent(), '');
      assert.ok(await page.locator('#songSeek').isDisabled());
      await page.locator('#playSong').click();
      await page.waitForFunction(() => !pauseSong.disabled && Number(songSeek.value) > 0 && Number(songSeek.value) < 2);
      assert.deepEqual(errors, []);
      console.log(engine.name(), 'passed paused and playing scrubs, cancelled drag, stop and restart');
    } finally { await browser.close(); }
  }
} finally { server.close(); }
