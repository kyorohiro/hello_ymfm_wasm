// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const origin = process.argv[2] ?? 'http://localhost:8000';
const browser = await chromium.launch({args:['--mute-audio']});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(new URL('/synth-fm2608/index.html', origin).href);
  const select = channel => page.locator('#channelTabs [data-channel="'+channel+'"]').click();
  const control = key => page.locator('[data-control="rhythm.'+key+'"] .param-value');
  const readVoice = () => Promise.all(['volume','left','right'].map(key => control(key).textContent()));
  await page.locator('#tab-rhythm').click();
  await page.locator('#liveUpdate').uncheck();
  const picker = page.getByLabel('Saved drum settings');
  assert(await picker.isDisabled());
  await select(0);
  await page.locator('#saveRhythmChannel').click();
  await picker.locator('option').nth(1).waitFor({state:'attached'});
  const bass = await picker.locator('option').nth(1).getAttribute('value');
  // Distinguish the destination state from both the song and factory defaults.
  await page.locator('[data-control="rhythm.sharedVolume"] .param-button').last().click();
  await page.locator('[data-control="rhythm.volume"] .param-button').last().click();
  const shared = await control('sharedVolume').textContent();
  const voices = [];
  for (let i=0;i<6;i++) {
    await select(i);
    voices.push(await readVoice());
  }
  const commands = [0x56,0x11,7,0x56,0x19,0x93,0x56,0x10,2,
    ...Array(8).fill([0x61,0x44,0xac]).flat(),0x66];
  const bytes = Buffer.alloc(256+commands.length);
  bytes.write('Vgm ');
  for (const [offset,value] of [[4,bytes.length-4],[8,0x171],[0x18,8*44100],[0x34,256-0x34],[0x48,8000000]]) bytes.writeUInt32LE(value,offset);
  bytes.set(commands,256);
  await page.locator('#songFileInput').setInputFiles({name:'snare.vgm',mimeType:'application/octet-stream',buffer:bytes});
  await page.locator('#songPlay').click();
  await page.waitForFunction(() => Number(document.querySelector('#songSeek').value) > .1);
  await page.locator('#songPause').click();
  await page.waitForFunction(() => document.querySelector('#songPlay').textContent === 'Resume');
  await select(1);
  await page.locator('#saveRhythmChannel').click();
  const file = page.locator('button[data-file-path="/presets/Snare.opna.json"]');
  await file.waitFor({state:'attached'});
  await page.locator('#songStop').click();
  await select(2);
  assert(await picker.isDisabled());
  await select(0);
  assert.deepEqual(await picker.locator('option').evaluateAll(options => options.map(o => o.value)), ['',bass]);
  await select(1);
  const path = '/presets/Snare.opna.json';
  assert.deepEqual(await picker.locator('option').evaluateAll(options => options.map(o => o.value)), ['',path]);
  if (await page.locator('#opnaFilesPanel').isVisible()) await page.locator('#opnaFilesToggle').click();
  await picker.focus();
  await picker.selectOption(path);
  await page.waitForFunction(() => document.querySelector('[data-control="rhythm.volume"] .param-value').textContent === '19');
  assert(await page.locator('#opnaFilesPanel').isHidden());
  assert.equal(await picker.evaluate(el => el === document.activeElement), false);
  await page.evaluate(() => {
    window.snareWrites = [];
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function(message,...args) {
      if (message?.type === 'write' && message.port === 0 && message.register === 0x10) window.snareWrites.push(message.value);
      return post.call(this,message,...args);
    };
  });
  await page.keyboard.down('a');
  await page.waitForFunction(() => window.snareWrites.includes(2));
  await page.keyboard.up('a');
  await page.waitForFunction(() => document.querySelector('#channelTabs [data-channel="1"]').getAttribute('aria-selected') === 'true');
  assert.deepEqual(await readVoice(),['19','ON','OFF']);
  assert.equal(await control('sharedVolume').textContent(),shared);
  for (const i of [0,2,3,4,5]) {
    await select(i);
    assert.deepEqual(await readVoice(),voices[i]);
  }
  assert.deepEqual(errors,[]);
  console.log('Paused snare recalled from its filtered picker and triggered with the keyboard; other five rhythm voices and shared level preserved.');
} finally {
  await browser.close();
}
