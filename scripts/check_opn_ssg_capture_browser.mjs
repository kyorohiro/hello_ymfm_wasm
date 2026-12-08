// SPDX-License-Identifier: BSD-3-Clause
// Run against docs/. Chromium's speaker output is muted.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const origin = process.argv[2] ?? 'http://localhost:8000';
const browser = await chromium.launch({args:['--mute-audio']});
try {
  for (const opna of [true,false]) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror',error => errors.push(error.message));
    await page.goto(new URL('/synth-fm'+(opna?'2608':'2610')+'/index.html',origin).href);
    const command = opna ? 0x56 : 0x58;
    const writes = [[2,0x34],[3,2],[6,17],[7,0x2d],[9,0x1a],[11,0x67],[12,0x45],[13,10]];
    const commands = [...writes.flatMap(pair => [command,...pair]),...Array(8).fill([0x61,0x44,0xac]).flat(),0x66];
    const bytes = Buffer.alloc(256+commands.length);
    bytes.write('Vgm '); bytes.writeUInt32LE(bytes.length-4,4); bytes.writeUInt32LE(0x171,8);
    bytes.writeUInt32LE(256-0x34,0x34); bytes.writeUInt32LE(8*44100,0x18);
    bytes.writeUInt32LE(8000000,opna?0x48:0x4c); bytes.set(commands,256);
    await page.locator(opna?'#songFileInput':'#vgmInput').setInputFiles({name:'channel.vgm',mimeType:'application/octet-stream',buffer:bytes});
    await page.locator('#songPlay').click();
    await page.waitForFunction(() => Number(document.querySelector('#songSeek').value) > .1);
    await page.locator('#songPause').click();
    await page.waitForFunction(() => document.querySelector('#songPlay').textContent === 'Resume');
    await page.locator(opna?'#tab-ssg':'#ssgTab').click();
    const tabs = page.locator(opna?'#channelTabs':'#ssgChannels');
    await tabs.locator('[data-channel="1"]').click();
    await page.locator('#saveSsgChannel').click();
    const file = page.locator('button[data-file-path="/presets/SSG CH2.ssg.json"]');
    await file.waitFor({state:'attached'});
    await page.locator('#songStop').click();
    await tabs.locator('[data-channel="0"]').click();
    if (!await file.isVisible()) {
      const folder = page.locator('summary[data-file-path="/presets"]');
      if (await folder.isVisible()) await folder.click();
    }
    await file.click();
    await page.waitForFunction(opna => {
      const item = document.querySelector((opna?'#channelTabs':'#ssgChannels')+' [data-channel="1"]');
      return item?.getAttribute(opna?'aria-selected':'aria-pressed') === 'true';
    },opna);
    await page.evaluate(() => {
      window.ssgWrites=[];
      const send=MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage=function(data,...args) {
        for (const cmd of Array.isArray(data)?data:[data]) if(cmd?.type==='write' && cmd.port===0) ssgWrites.push([cmd.register,cmd.value]);
        return send.call(this,data,...args);
      };
    });
    await page.keyboard.down('a');
    await page.waitForFunction(() => ssgWrites.some(([r,v]) => r===9 && (v&16)) && ssgWrites.some(([r,v]) => r===13 && v===10));
    await page.keyboard.up('a');
    assert.deepEqual(errors,[]);
    console.log((opna?'FM2608':'FM2610')+' paused CH2 saved, recalled from Files after Stop, and keyed with captured envelope');
    await page.close();
  }
} finally {await browser.close();}
