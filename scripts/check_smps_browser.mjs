// SPDX-License-Identifier: BSD-3-Clause
import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {probe,fmProbe} from '../docs/synth-smps/demo.js';
import {createStoredZipBytes} from '../docs/vgm_analyzer/stored_zip.js';

const zip = createStoredZipBytes([
  {name:'test/demo.0000.sm2',data:probe},
  {name:'test/short.sm2',data:probe.slice(0,3)},
  {name:'test/ignore.sfx',data:probe}
]);
for (const engine of [chromium,webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({viewport:{width:390,height:720}});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const path = new URL(route.request().url()).pathname;
      if (!/^\/(synth-smps|synth|vgm_analyzer|js|generated)\/[a-z0-9_.]+$/.test(path)) return route.abort();
      await route.fulfill({body:await readFile(new URL('../docs'+path,import.meta.url)),
        contentType:path.endsWith('.wasm')?'application/wasm':path.endsWith('.js')?'text/javascript':'text/html'});
    });
    await page.goto('http://localhost/synth-smps/index.html');
    await page.locator('.active').waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    await page.setInputFiles('#file',{name:'local.zip',mimeType:'application/zip',buffer:Buffer.from(zip)});
    await page.waitForSelector('#header:has-text("filename")');
    assert.equal(await page.locator('#songs option').count(),3);
    for(let i=0;i<10;i++) await page.click('#step');
    assert.ok(await page.isDisabled('#step'));
    await page.click('#reset');
    assert.match(await page.textContent('.active'),/MOD/);
    await page.click('button:text-is("PSG1")');
    assert.match(await page.textContent('.active'),/PSG ENV/);
    await page.selectOption('#songs',{index:2});
    await page.waitForSelector('#status:has-text("Expected")');
    assert.equal(await page.locator('tbody tr').count(),0);
    await page.setInputFiles('#file',{name:'base.sm2',mimeType:'application/octet-stream',buffer:Buffer.from(probe)});
    await page.waitForSelector('#header:has-text("estimated")');
    await page.fill('#address','0000');
    await page.click('#load');
    await page.waitForSelector('#header:has-text("manual")');
    await page.click('#monitor');
    await page.click('#frame');
    assert.match(await page.textContent('#time'),/Frame 1 · Tick 1/);
    assert.equal(await page.locator('#clock tr.changed').count(),2);
    await page.click('#run');
    await page.waitForSelector('#time:has-text("Halted")');
    await page.click('#restart');
    assert.match(await page.textContent('#time'),/Frame 0/);
    assert.ok(await page.isDisabled('#play'));
    await page.setInputFiles('#file',{name:'note.0000.sm2',mimeType:'application/octet-stream',buffer:Buffer.from(fmProbe())});
    await page.waitForSelector('#play:enabled');
    await page.click('#play');
    await page.waitForFunction(()=>document.querySelector('#clock tbody').innerText.includes('On') || document.querySelector('#status').textContent);
    assert.equal(await page.textContent('#status'),'');
    await page.click('#play');
    await page.waitForSelector('#play:has-text("Resume")');
    const frozen=await page.textContent('#time');
    await page.waitForTimeout(100);
    assert.equal(await page.textContent('#time'),frozen);
    await page.click('#play');
    await page.waitForFunction(t=>document.querySelector('#time').textContent!==t,frozen);
    await page.click('#restart');
    assert.match(await page.textContent('#time'),/Frame 0/);
    await page.click('#play');
    await page.selectOption('#songs',{index:0});
    await page.waitForSelector('#play:disabled:has-text("Play FM")');
    if (process.argv[2]) {
      await page.setInputFiles('#directory',process.argv[2]);
      await page.waitForFunction(()=>document.querySelector('#songs').length===32 || document.querySelector('#status').textContent);
      assert.equal(await page.textContent('#status'),'');
      await page.waitForSelector('#play:has-text("Play FM + PSG + DAC")');
      await page.click('#play');
      await page.waitForFunction(()=>document.querySelector('#clock tbody tr:last-child td:nth-child(6)')?.textContent==='15' || document.querySelector('#clock tbody tr:last-child td:nth-child(5)')?.textContent==='On' || document.querySelector('#status').textContent);
      assert.equal(await page.textContent('#status'),'');
      await page.waitForFunction(()=>document.querySelector('#clock tbody tr:first-child td:nth-child(4)')?.textContent.startsWith('$') || document.querySelector('#status').textContent);
      assert.equal(await page.textContent('#status'),'');
      await page.click('#restart');
      for (let i=1;i<=31;i++) {
        await page.selectOption('#songs',{index:i});
        await page.click('#frame');
        assert.match(await page.textContent('#time'),/Frame 1 ·/);
        assert.equal(await page.textContent('#status'),'');
      }
    }
    await page.click('#newProject');
    await page.waitForSelector('#sequenceModes button[aria-pressed=true]:text-is("Source")');
    const source=await page.inputValue('#editor');
    assert.match(source,/FM1:/);
    assert.match(source,/NOTE C3, 96/);
    await page.fill('#editor',source.replace('FM1:', 'FM1:\n    JUMP lead\nlead:'));
    await page.click('#apply');
    assert.match(await page.textContent('#status'),/Applied/);
    await page.click('#sequenceModes button:text-is("FM1")');
    assert.match(await page.inputValue('#editor'),/JUMP \$0012/);
    await page.click('#sequenceModes button:text-is("Source")');
    assert.match(await page.inputValue('#editor'),/lead:/);
    await page.fill('#editor',source.replace('NOTE C3','NOTE Db4'));
    await page.click('#apply');
    await page.click('#sequenceModes button:text-is("FM1")');
    const listing=await page.inputValue('#editor');
    assert.match(listing,/VOICE/);
    assert.match(listing,/NOTE C#4, 96/);
    await page.fill('#editor',listing.replace(', 96',''));
    await page.click('#apply');
    assert.match(await page.textContent('#status'),/Keep 2 bytes/);
    await page.click('#revert');
    await page.fill('#editor',listing.replace(', 96',', 72'));
    await page.click('#apply');
    assert.match(await page.inputValue('#editor'),/, 72/);
    await page.click('#sequenceModes button:text-is("Hex")');
    assert.match(await page.inputValue('#editor'),/B2 48/);
    await page.click('#files button:has-text("fm/00.hex")');
    await page.waitForSelector('#voicePanel');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    const voice=await page.inputValue('#editor');
    await page.click('[aria-label="Decrease Algorithm"]');
    await page.click('[aria-label="Increase OP2 TL"]');
    await page.click('[data-envelope-operator="2"]');
    await page.waitForSelector('[data-envelope-operator="2"][aria-pressed=true]');
    await page.locator('[data-envelope-handle="attack"]').press('ArrowRight');
    assert.equal(await page.textContent('[aria-label="OP2 AR"]'),'30');
    await page.click('#sequenceModes button:text-is("Hex")');
    assert.match(await page.inputValue('#editor'),/^06[\s\S]*1F 1F 1E 1F[\s\S]*18 2F 39 40/);
    await page.click('#sequenceModes button:text-is("Parameters")');
    assert.equal(await page.textContent('[aria-label="OP2 TL"]'),'57');
    await page.click('#revert');
    assert.equal(await page.textContent('[aria-label="OP2 TL"]'),'56');
    await page.click('#sequenceModes button:text-is("Hex")');
    await page.fill('#editor','XX');
    await page.click('#apply');
    assert.match(await page.textContent('#status'),/Line 1/);
    await page.click('#revert');
    assert.equal(await page.inputValue('#editor'),voice);
    const edited=voice.replace(/^07/,'06');
    assert.notEqual(edited,voice);
    await page.fill('#editor',edited);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    await page.click('#listen');
    await page.waitForSelector('#play:has-text("Pause")');
    await page.click('#restart');
    assert.equal(await page.locator('#tracks button').count(),2);
    const index=await page.evaluate(()=>document.querySelector('#songs').selectedIndex);
    await page.selectOption('#songs',{index:0});
    await page.selectOption('#songs',{index});
    await page.click('#project');
    assert.equal(await page.inputValue('#editor'),edited);
    await page.fill('#editor','unfinished');
    const download=page.waitForEvent('download');
    await page.click('#saveProject');
    const archive=await download;
    assert.match(archive.suggestedFilename(),/\.smps\.zip$/);
    await page.click('#inspect');
    await page.setInputFiles('#file',{name:archive.suggestedFilename(),mimeType:'application/zip',
      buffer:await readFile(await archive.path())});
    await page.waitForSelector('#project[aria-pressed=true]');
    assert.equal(await page.locator('#songs option').count(),index+2);
    assert.equal(await page.inputValue('#editor'),'unfinished');
    await page.click('#revert');
    assert.equal(await page.inputValue('#editor'),edited);
    await page.click('#listen');
    await page.waitForSelector('#play:has-text("Pause")');
    await page.click('#restart');
    await page.click('#project');
    await page.click('button:text-is("Duplicate as VOICE $01")');
    assert.equal(await page.textContent('#path'),'fm/01.hex');
    await page.click('button:text-is("Remove VOICE $01")');
    await page.click('#files button:text-is("sequence.hex")');
    await page.click('#sequenceModes button:text-is("Source")');
    await page.click('button:text-is("+ PSG1")');
    await page.click('button:text-is("+ FM2")');
    assert.match(await page.inputValue('#editor'),/FM2:\s+VOICE \$00\s+END/);
    assert.equal(await page.locator('#tracks button').count(),4);
    if(process.argv[2]) {
      await page.setInputFiles('#file',process.argv[2]+'/Z80Drv_0925_Final.bin');
      await page.waitForSelector('#header:has-text("PSG bank loaded")');
      await page.click('button:text-is("+ PSG1")');
      const draft=await page.inputValue('#editor');
      assert.match(draft,/PSG1:\s+END/);
      await page.fill('#editor',draft.replace('PSG1:', 'PSG1: NOTE C2, 96'));
      await page.click('#listen');
      await page.waitForSelector('#play:has-text("Pause")');
      await page.waitForFunction(()=>document.querySelector('#clock tbody tr:last-child td:nth-child(5)')?.textContent==='On');
      await page.click('#restart');
    }
    assert.deepEqual(errors,[]);
    console.log(engine.name(),'passed');
  } finally { await browser.close(); }
}
