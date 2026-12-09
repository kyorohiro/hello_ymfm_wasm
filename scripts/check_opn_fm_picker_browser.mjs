// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

function reference(opna) {
  const write = opna ? 0x56 : 0x58;
  const commands = [];
  for (const [reg,value] of [[0x27,0x40],[0xac,0x18],[0xa8,17],[0xad,0x20],[0xa9,37],
    [0xae,0x28],[0xaa,57],[0xa6,0x22],[0xa2,77],[0xb2,7],[0xb6,0xc0],[0x28,0xf2]]) {
    commands.push(write,reg,value);
  }
  commands.push(...Array(8).fill([0x61,0x44,0xac]).flat(),0x66);
  const data = Buffer.alloc(256 + commands.length);
  data.write('Vgm ');
  for (const [offset,value] of [[4,data.length-4],[8,0x171],[0x18,8*44100],[0x34,256-0x34],[opna?0x48:0x4c,8000000]]) data.writeUInt32LE(value,offset);
  data.set(commands,256);
  return data;
}

const browser = await chromium.launch({args:['--mute-audio']});
try {
  for (const opna of [true,false]) {
    const model = opna?'2608':'2610';
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror',error => errors.push(error.message));
    await page.goto(new URL('/synth-fm'+model+'/index.html',process.argv[2] ?? 'http://localhost:8000').href);
    const select = index => page.locator((opna?'#channelTabs':'#fmChannels')+' [data-channel="'+index+'"]').click();
    const picker = page.getByLabel('Saved FM presets');
    await page.locator(opna?'#songFileInput':'#vgmInput').setInputFiles({name:'special.vgm',mimeType:'application/octet-stream',buffer:reference(opna)});
    await page.locator('#songPlay').click();
    await page.waitForFunction(() => Number(document.querySelector('#songSeek').value) > .1);
    await page.locator('#songPause').click();
    await page.waitForFunction(() => document.querySelector('#songPlay').textContent === 'Resume');
    for (const format of ['fm.json','vgi','tfi']) {
      await page.locator(opna?'#tab-setting':'#settingTab').click();
      await page.locator('#fmCaptureFormat').selectOption(format);
      await page.locator(opna?'#tab-fm':'#fmTab').click();
      await select(2);
      await page.locator('#saveFmChannel').click();
      await picker.locator('option[value="/presets/FM CH3.'+format+'"]').waitFor({state:'attached'});
    }
    await page.locator('#songStop').click();
    const files = page.locator(opna?'#opnaFilesPanel':'#filesPanel');
    if (await files.isVisible()) await page.locator(opna?'#opnaFilesToggle':'#filesToggle').click();
    await page.evaluate(() => {
      window.keyWrites = [];
      const send = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function(data, ...args) {
        for (const cmd of Array.isArray(data) ? data : [data]) {
          if (cmd?.type === 'write' && cmd.port === 0 && cmd.register === 0x28) keyWrites.push(cmd.value);
        }
        return send.call(this, data, ...args);
      };
    });
    for (const format of ['vgi','tfi','fm.json']) {
      await select(1);
      await picker.focus();
      await picker.selectOption('/presets/FM CH3.'+format);
      const target = format === 'fm.json' ? 2 : 1;
      await page.locator((opna?'#channelTabs':'#fmChannels')+' [data-channel="'+target+'"]['+(opna?'aria-selected':'aria-pressed')+'="true"]').waitFor();
      await page.waitForFunction(() => /ALGO 7/i.test(document.querySelector('#fmAlgorithm').textContent));
      assert(!await picker.evaluate(el => el === document.activeElement));
      assert(await files.isHidden());
      await page.waitForFunction(() => !document.querySelector('#fmPresetPicker').disabled);
      await page.evaluate(() => {keyWrites.length = 0;});
      await page.keyboard.down('a');
      await page.waitForFunction(ch => keyWrites.some(value => (value & 7) === ch && (value & 0xf0)),target);
      await page.keyboard.up('a');
    }
    const mode = page.locator(opna?'#channel3Mode [data-mode="special"]':'#fmChannel3SpecialControls [aria-label="CH3 Special mode"]');
    assert.equal(await mode.getAttribute('aria-pressed'),'true');
    const values = await page.locator((opna?'#channel3Frequencies':'#fmChannel3SpecialControls')+' .param-value').allTextContents();
    for (const fnum of [17,37,57,589]) assert(values.includes(String(fnum)), JSON.stringify(values));
    assert.deepEqual(errors,[]);
    console.log('FM'+model+' recalled TFI/VGI on CH2 and restored captured CH3 special pitches from JSON.');
    await page.close();
  }
} finally {await browser.close();}
