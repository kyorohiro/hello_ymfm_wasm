// SPDX-License-Identifier: BSD-3-Clause
import {chromium,webkit} from 'playwright';
import {createServer} from 'node:http';
import {gzipSync} from 'node:zlib';
import {readFile} from 'node:fs/promises';
import {fixture} from '../docs/vgm_analyzer/multipcm_fixture.mjs';
import assert from 'node:assert/strict';

const docs=new URL('../docs/',import.meta.url);
const server=createServer(async(req,res)=>{
  try{
    const file=new URL('.'+req.url,docs);
    if(!file.href.startsWith(docs.href))throw Error();
    const body=await readFile(file);
    const type={js:'text/javascript',html:'text/html',css:'text/css',wasm:'application/wasm'};
    res.writeHead(200,{'Content-Type':type[file.pathname.split('.').pop()]||'application/octet-stream'}).end(body);
  }catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
try{
  for(const engine of [chromium,webkit]){
    const browser=await engine.launch();
    try{
      const page=await browser.newPage();
      page.setDefaultTimeout(8000);
      const errors=[];
      page.on('pageerror',e=>{console.error(e);errors.push(e);});
      await page.goto('http://127.0.0.1:'+server.address().port+'/vgm_analyzer/index.html');
      await page.locator('#fileInput').setInputFiles({name:'dual.vgz',mimeType:'application/gzip',buffer:gzipSync(fixture(true,true))});
      await page.waitForFunction(()=>!document.querySelector('#playButton').disabled);
      const toggles=page.locator('[data-part-id="multipcm"]');
      assert.equal(await toggles.count(),28);
      await toggles.first().dispatchEvent('click');
      await toggles.last().dispatchEvent('click',{shiftKey:true});
      assert.equal(await page.locator('[data-part-id="multipcm"][aria-pressed="true"]').count(),1);
      await toggles.last().dispatchEvent('click',{shiftKey:true});
      assert.equal(await page.locator('[data-part-id="multipcm"][aria-pressed="true"]').count(),27);
      await page.locator('#noteishTab').click();
      await page.locator('.multipcm-monitor').first().waitFor({state:'attached'});
      assert.equal(await page.locator('.multipcm-monitor .fm-channels button').count(),56);
      await page.locator('#tfiInfoTab').click();
      await page.locator('button[aria-controls="multipcmInstrument0"]').click();
      await page.locator('#multipcmInstrument0 select option').first().waitFor({state:'attached'});
      if(process.argv[2]){
        await page.reload();
        await page.locator('#fileInput').setInputFiles(process.argv[2]);
        await page.waitForFunction(()=>!document.querySelector('#playButton').disabled);
        await page.locator('#tfiInfoTab').click();
        const panel=page.locator('#multipcmInstrument0');
        await panel.locator('select option').first().waitFor({state:'attached'});
        await panel.locator('canvas').waitFor({state:'visible'});
        assert.ok(await panel.getByText('Download WAV',{exact:true}).isEnabled());
        console.log(engine.name(),'local VGZ samples:',await panel.locator('select option').count());
      }
      assert.deepEqual(errors,[]);
      console.log(engine.name(),'VGZ, dual MultiPCM + YM3438, 56 voice buttons and instrument list OK');
    }finally{await browser.close();}
  }
}finally{server.close();}
