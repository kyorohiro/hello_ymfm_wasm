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
    const audit = window.fmAudit = {gate:false, tl:null, frames:[], writes:[]};
    const Worklet = window.AudioWorkletNode;
    window.AudioWorkletNode = class extends Worklet {
      constructor(...args) {
        super(...args);
        this.port.addEventListener('message', ({data}) => {
          if (data?.type !== 'opnb-timed-writes') return;
          audit.writes.push(...data.writes);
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
  await page.reload();
  await checkNeoGeoOverview(page);
  await page.reload();
  await checkSsgOverview(page);
  for (const variant of ['ym2610','ym2610b']) {
    await page.reload();
    await checkPausedModulation(page,variant);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

async function checkNeoGeoOverview(page) {
  const physical = [2, 3, 5, 6];
  const levels = [17, 38, 59, 80];
  await page.locator('[data-variant="ym2610"]').click();
  await page.locator('#showFmOverview').check();
  await page.locator('#codeTab').click();
  const source = `const {fm} = await useSoundChip("ym2610");
const voices = [CH1, CH2, CH3, CH4];
const levels = ${JSON.stringify(levels)};
for (const voice of voices) fm.setPreset(voice, FM_PRESETS["two-op-bell"]);
const phrase = fm.build(b => {
  voices.forEach((voice, i) => {
    const start = 0.25 + i * 0.6;
    b.atSeconds(start).noteOn(voice, "E4");
    b.atSeconds(start + 0.2).setOperator(voice, OP4, {tl: levels[i]});
    b.atSeconds(start + 0.4).noteOff(voice);
  });
});
await fm.schedule(phrase, {name:"four-voices"});`;
  await page.locator('#code').fill(source);
  const cards = page.locator('#fmOverview .overview-card');
  assert.deepEqual(await cards.evaluateAll(nodes => nodes.map(node => node.ariaLabel)), physical.map(ch => 'CH'+ch));
  await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#fmOverview .overview-card')];
    const channels = [...document.querySelectorAll('#fmChannels [data-channel]')].slice(1);
    const capture = () => cards.map((card, i) => {
      const table = card.querySelector('table');
      const op = table.tBodies[0].rows[3];
      const tlColumn = [...table.tHead.rows[0].cells].findIndex(cell => cell.textContent === 'TL');
      return {tl:Number(op.cells[tlColumn].textContent), op:op.cells[0].classList.contains('operator-key-on'),
        gate:card.querySelector('header b').textContent, lit:channels[i].classList.contains('channel-active')};
    });
    let previous;
    new MutationObserver(() => {
      const states = capture(), key = JSON.stringify(states);
      if (key === previous) return;
      previous = key;
      fmAudit.frames.push({states, waves:cards.map(card => card.querySelector('canvas').toDataURL())});
    }).observe(document.querySelector('#fmPanel'), {subtree:true, childList:true,
      attributes:true, attributeFilter:['class'], characterData:true});
  });
  await page.locator('#runCode').click();
  await page.waitForFunction(last => fmAudit.frames.some(({states}) => states[3].tl === last && states[3].gate === 'Off'), levels[3]);
  const {frames, writes} = await page.evaluate(() => fmAudit);
  const expectedWrites = physical.flatMap((ch,i) => {
    const port = ch > 3 ? 1 : 0, slot = (ch-1) % 3, key = 4*port + slot;
    return [[0,0x28,0xf0|key], [port,0x4c+slot,levels[i]], [0,0x28,key]];
  });
  assert.deepEqual(writes.filter(w => (w.port === 0 && w.register === 0x28) ||
    (w.register >= 0x4c && w.register <= 0x4e)).map(w => [w.port,w.register,w.value]), expectedWrites);
  let cursor = frames.findIndex(({states}) => states.every(s => s.tl === 127 && !s.lit));
  assert(cursor >= 0, 'all four bell presets are visible before playback');
  for (let i = 0; i < physical.length; i++) {
    for (const [on, edited] of [[true,false],[true,true],[false,true]]) {
      const before = frames[cursor];
      const expected = levels.map((tl,j) => ({
        tl:j < i || (j === i && edited) ? tl : 127, op:j === i && on,
        gate:j === i && on ? 'On' : 'Off', lit:j === i && on,
      }));
      // Every visible transition must match; skipping unexpected states could hide a flash on the wrong voice.
      const next = frames[++cursor];
      assert.deepEqual(next?.states, expected, 'physical CH'+physical[i]+' gate/TL transition');
      for (let j = 0; j < physical.length; j++) {
        assert.equal(next.waves[j] !== before.waves[j], j === i && on && edited,
          'envelope change on physical CH'+physical[j]);
      }
    }
  }
  await page.locator('#stopCode').click();
  console.log('YM2610: four scheduled voices map to physical CH2/3/5/6; no gate, TL or envelope leaks between cards.');
}

async function checkSsgOverview(page) {
  await page.locator('#ssgTab').click();
  await page.locator('#showSsgOverview').check();
  await page.locator('#codeTab').click();
  await page.locator('#code').fill(`const {fm} = await useSoundChip("ym2610b");
const phrase = fm.build(b => {
  b.write(0, 7, 0x38);
  for (let ch = 0; ch < 3; ch++) {
    b.atSeconds(0.5 + ch * 0.6).write(0, ch * 2, 100 + ch).write(0, ch * 2 + 1, 0);
    b.write(0, 8 + ch, 9 + ch);
    b.atSeconds(0.8 + ch * 0.6).write(0, 8 + ch, 0);
  }
});
await fm.schedule(phrase, {name:"ssg-voices", repeatSeconds:3});`);
  await page.locator('#runCode').click();
  for (let ch = 0; ch < 3; ch++) {
    for (const on of [true,false]) {
      await page.waitForFunction(({ch,on}) => {
        const rows = [...document.querySelectorAll('#ssgOverview tbody tr')];
        const buttons = [...document.querySelector('#ssgChannels').children].slice(1);
        return rows[ch].cells[1].textContent === String(100 + ch) &&
          rows.every((row,i) => Number(row.cells[4].textContent) === (on && i === ch ? 9 + ch : 0)) &&
          buttons.every((button,i) => button.classList.contains('channel-active') === (on && i === ch)) &&
          fmAudit.writes.some(w => w.port === 0 && w.register === 8 + ch && w.value === (on ? 9 + ch : 0));
      }, {ch,on}, {timeout:6000});
    }
  }
  // Stop during the next sounding note, then wait beyond the next reserved onset.
  await page.waitForSelector('#ssgChannels .channel-active');
  await page.locator('#stopCode').click();
  await page.waitForFunction(() => !document.querySelector('#ssgChannels .channel-active'));
  await page.waitForTimeout(700);
  assert.equal(await page.locator('#ssgChannels .channel-active').count(), 0);
  console.log('YM2610B scheduled SSG: CH1–3 tone periods, volumes and activity follow worklet writes and clear on Stop.');
}

async function checkPausedModulation(page,variant) {
  // Use CH5 in the four-voice layout and CH1 in the six-voice layout.
  const physical = variant === 'ym2610' ? 4 : 0;
  const port = Math.floor(physical / 3), register = 0xb4 + physical % 3;
  const commands = [0x58,0x22,3,0x58+port,register,0x91,0x58,0x28,0xf0 + port*4 + physical%3,
    ...Array(12).fill([0x61,0x44,0xac]).flat(),0x66];
  const bytes = Buffer.alloc(256 + commands.length);
  bytes.write('Vgm '); bytes.writeUInt32LE(bytes.length-4,4); bytes.writeUInt32LE(0x171,8);
  bytes.writeUInt32LE(256-0x34,0x34); bytes.writeUInt32LE(12*44100,0x18);
  bytes.writeUInt32LE(8000000 + (variant === 'ym2610b' ? 0x80000000 : 0),0x4c);
  bytes.set(commands,256);
  await page.locator('[data-variant="'+variant+'"]').click();
  await page.locator('#vgmInput').setInputFiles({name:variant+'-mod.vgm',mimeType:'application/octet-stream',buffer:bytes});
  await page.locator('#songPlay').click();
  await page.waitForFunction(() => Number(document.querySelector('#songSeek').value) > 0.1);
  await page.locator('#songPause').click();
  await page.waitForFunction(() => document.querySelector('#songPlay').textContent === 'Resume');
  await page.locator('#fmChannels [data-channel="'+physical+'"]').click();
  const position = await page.locator('#songSeek').inputValue();
  await page.keyboard.down('a');
  await page.evaluate(() => {
    window.modWrites = [];
    const send = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function(message,...args) {
      for (const item of Array.isArray(message) ? message : [message]) {
        if (item?.type === 'write') modWrites.push([item.port,item.register,item.value]);
      }
      return send.call(this,message,...args);
    };
  });
  await page.locator('#monitorModulationWheel').fill('64');
  assert.equal(await page.locator('#modulationWheel').inputValue(),'64');
  assert.deepEqual(await page.evaluate(() => modWrites),[[0,0x22,11],[port,register,0x95]]);
  assert.equal(await page.locator('#songSeek').inputValue(),position);
  await page.keyboard.up('a');
  await page.locator('#songPlay').click();
  await page.waitForFunction(p => Number(document.querySelector('#songSeek').value) > Number(p),position);
  assert.equal(await page.locator('#modulationWheel').inputValue(),'0');
  assert(await page.evaluate(([port,register]) => modWrites.some(([p,r,v]) => p===port && r===register && v===0x91),[port,register]));
  assert(await page.evaluate(() => modWrites.some(([p,r,v]) => p===0 && r===0x22 && v===3)));
  await page.locator('#songStop').click();
  console.log(variant+' paused modulation changes only CH'+(physical+1)+' PMS and shared LFO; Resume restores both.');
}
