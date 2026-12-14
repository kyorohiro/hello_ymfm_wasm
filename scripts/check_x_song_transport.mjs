// SPDX-License-Identifier: BSD-3-Clause
// Supply a song longer than 18 seconds, followed by its PDX if required.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, webkit} from 'playwright';
import {mdxBankName} from '../docs/synth-x-fm2151/mdx.js';
import {createStoredZipBytes} from '../docs/vgm_analyzer/stored_zip.js';

const files = process.argv.slice(2);
assert.ok(files.length, 'Expected a song path');
async function checkBankSelection(page, scorePath, bankPath) {
  const score = await readFile(scorePath);
  const name = mdxBankName(score);
  if (!name) return;
  const bank = await readFile(bankPath);
  const archive = createStoredZipBytes([
    {name:'first/song.mdx', data:score},
    {name:'second/song.mdx', data:score},
    {name:'other/song.mdx', data:score},
    {name:'second/' + name, data:bank},
    {name:'other/' + name, data:new Uint8Array(1)},
  ]);
  const input = page.locator('#songFile');
  const play = page.locator('#playSong');
  const choice = page.locator('#songBankChoice');
  await input.setInputFiles({name:'banks.zip', mimeType:'application/zip', buffer:Buffer.from(archive)});
  // The page already contains the original song, followed by the three ZIP songs.
  await play.click();
  await choice.waitFor();
  assert.equal(await choice.locator('option').count(), 3);
  await page.locator('#songs').selectOption('2');
  assert.ok(await choice.isHidden());
  await play.click();
  await page.waitForFunction(() => !pauseSong.disabled);
  await page.locator('#songs').selectOption('1');
  await play.click();
  await choice.waitFor();
  const label = await choice.locator('option').allTextContents();
  await choice.selectOption({label:label.find(path => path.endsWith('/other/' + name))});
  await choice.waitFor();
  await page.waitForFunction(() => !playSong.disabled && document.querySelector('#status').textContent.includes('PDX'));
  await choice.selectOption({label:label.find(path => path.endsWith('/second/' + name))});
  await page.waitForFunction(() => !pauseSong.disabled);
  await page.locator('#stopSong').click();
  await play.click();
  await page.waitForFunction(() => !pauseSong.disabled);
  assert.ok(await choice.isHidden());
  await page.locator('#songs').selectOption('3');
  await play.click();
  await choice.waitFor();
  assert.ok((await page.locator('#status').textContent()).includes('Incomplete PDX'));
  await choice.selectOption({label:label.find(path => path.endsWith('/second/' + name))});
  await page.waitForFunction(() => !pauseSong.disabled);
  await input.setInputFiles(scorePath);
  await play.click();
  await page.locator('#attachBank').waitFor();
  assert.ok(await choice.isHidden());
  const external = page.locator('#songBankFile');
  await external.setInputFiles({name:'wrong.pdx', mimeType:'application/octet-stream', buffer:bank});
  await page.waitForFunction(() => !attachBank.hidden && document.querySelector('#status').textContent.startsWith('Select '));
  await external.setInputFiles({name, mimeType:'application/octet-stream', buffer:Buffer.alloc(1)});
  await page.waitForFunction(() => !attachBank.hidden && !playSong.disabled && document.querySelector('#status').textContent.includes('Incomplete PDX'));
  await external.setInputFiles(bankPath);
  await page.waitForFunction(() => !pauseSong.disabled);
}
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
      if (/\.mdx$/i.test(files[0]) && files.length === 2) {
        await checkBankSelection(page, ...files);
        console.log(engine.name(), 'passed same-folder, ambiguous, remembered and missing PDX selection');
      }
      assert.deepEqual(errors, []);
      console.log(engine.name(), 'passed paused and playing scrubs, cancelled drag, stop and restart');
    } finally { await browser.close(); }
  }
} finally { server.close(); }
