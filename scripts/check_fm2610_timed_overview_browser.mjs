// SPDX-License-Identifier: BSD-3-Clause
// Run against a local server serving docs/. No audio is sent to speakers.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const origin = process.argv[2] ?? 'http://localhost:8000';
const browser = await chromium.launch({args:['--mute-audio']});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === new URL(origin).origin || ['data:', 'blob:'].includes(url.protocol)
      ? route.continue() : route.abort();
  });
  await page.addInitScript(() => {
    const audit = window.fmAudit = {gate:false, tl:null, frames:[]};
    const Worklet = window.AudioWorkletNode;
    window.AudioWorkletNode = class extends Worklet {
      constructor(...args) {
        super(...args);
        this.port.addEventListener('message', ({data}) => {
          if (data?.type !== 'opnb-timed-writes') return;
          for (const {port, register, value} of data.writes) {
            if (port !== 0) continue;
            if (register === 0x28 && (value & 7) === 0) audit.gate = Boolean(value & 0xf0);
            if (register === 0x4c) audit.tl = value & 127;
          }
        });
      }
    };
  });
  await page.goto(new URL('/synth-fm2610/index.html', origin).href);
  await page.locator('#showFmOverview').check();
  if (!await page.locator('#filesPanel').isVisible()) await page.locator('#filesToggle').click();
  await page.locator('[data-file-path="/examples/timed-fm.js"]').click();
  await page.locator('#codeTab').click();
  await page.evaluate(() => {
    const card = document.querySelector('#fmOverview [aria-label="CH1"]');
    const table = card.querySelector('table');
    const tlColumn = Array.from(table.tHead.rows[0].cells).findIndex(cell => cell.textContent === 'TL');
    const operator = table.tBodies[0].rows[3].cells;
    const channel = document.querySelector('#fmChannels [data-channel="0"]');
    const gate = card.querySelector('header b');
    const canvas = card.querySelector('canvas');
    let previous = '';
    // Sample after DOM changes, once the synchronous overview paint is complete.
    new MutationObserver(() => {
      const tl = Number(operator[tlColumn].textContent);
      const state = {lit:channel.classList.contains('channel-active'), gate:gate.textContent,
        opOn:operator[0].classList.contains('operator-key-on'), tl,
        writtenGate:fmAudit.gate, writtenTl:fmAudit.tl};
      const key = JSON.stringify(state);
      if (key !== previous) {
        previous = key;
        fmAudit.frames.push({...state, envelope:canvas.toDataURL()});
      }
    }).observe(document.querySelector('#fmPanel'), {subtree:true, childList:true,
      attributes:true, attributeFilter:['class'], characterData:true});
  });
  await page.locator('#runCode').click();
  await page.waitForFunction(() => fmAudit.frames.some(frame => frame.writtenTl === 23 && !frame.writtenGate &&
    frame.tl === 23 && !frame.lit && frame.gate === 'Off' && !frame.opOn));
  const frames = await page.evaluate(() => fmAudit.frames);
  const first = frames.findIndex(f => f.lit && f.gate === 'On' && f.opOn && f.tl === 127 && f.writtenGate && f.writtenTl === null);
  const changed = frames.findIndex((f,i) => i > first && f.lit && f.gate === 'On' && f.opOn && f.tl === 23 && f.writtenGate && f.writtenTl === 23);
  const released = frames.findIndex((f,i) => i > changed && !f.lit && f.gate === 'Off' && !f.opOn && f.tl === 23 && !f.writtenGate);
  assert(first >= 0 && changed > first && released > changed, JSON.stringify(frames.map(({envelope,...state}) => state)));
  assert(!frames.slice(0,changed).some(f => f.tl === 23 && f.writtenTl === null), 'TL must not change at reservation time');
  assert.notEqual(frames[first].envelope, frames[changed].envelope, 'held OP4 TL edit redraws the envelope');
  assert.equal(frames[changed].envelope, frames[released].envelope, 'key-off preserves the configured envelope');
  await page.locator('#stopCode').click();
  assert.deepEqual(errors, []);
  console.log('YM2610B timed-fm.js: CH1 gate, OP4 key, TL 127 → 23 and envelope follow rendered writes.');
} finally {
  await browser.close();
}
