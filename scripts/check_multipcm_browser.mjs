// SPDX-License-Identifier: BSD-3-Clause
import {chromium,webkit} from 'playwright';
import {createServer} from 'node:http';
import {gzipSync} from 'node:zlib';
import {readFile} from 'node:fs/promises';
import {fixture} from '../docs/vgm_analyzer/multipcm_fixture.mjs';
import assert from 'node:assert/strict';

import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const flat=process.argv[3];
const docs=flat?pathToFileURL(resolve(flat)+'/'):new URL('../docs/',import.meta.url);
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
      const page=await browser.newPage({viewport:{width:1440,height:1000}});
      page.setDefaultTimeout(8000);
      // Tap the final output and mute only the test browser downstream.
      await page.addInitScript(()=>{
        const connect=AudioNode.prototype.connect;
        window.outputProbes=[];
        AudioNode.prototype.connect=function(target,...args){
          if(target!==this.context.destination)return connect.call(this,target,...args);
          const probe=this.context.createAnalyser(),mute=this.context.createGain();
          mute.gain.value=0;
          window.outputProbes.push(probe);
          connect.call(this,probe,...args);
          connect.call(probe,mute);
          connect.call(mute,target);
          return target;
        };
      });
      const errors=[];
      page.on('pageerror',e=>{console.error(e);errors.push(e);});
      await page.goto('http://127.0.0.1:'+server.address().port+(flat?'/index.html':'/vgm_analyzer/index.html'));
      await page.locator('#fileInput').setInputFiles({name:'dual.vgz',mimeType:'application/gzip',buffer:gzipSync(fixture(true,true))});
      await page.waitForFunction(()=>!document.querySelector('#playButton').disabled);
      const toggles=page.locator('[data-part-id="multipcm"]');
      assert.equal(await toggles.count(),28);
      await toggles.first().dispatchEvent('click');
      await toggles.last().dispatchEvent('click',{shiftKey:true});
      assert.equal(await page.locator('[data-part-id="multipcm"][aria-pressed="true"]').count(),1);
      await toggles.last().dispatchEvent('click',{shiftKey:true});
      assert.equal(await page.locator('[data-part-id="multipcm"][aria-pressed="true"]').count(),27);
      await page.locator('#operatorInfoTab').click();
      await page.locator('.multipcm-monitor').first().waitFor({state:'attached'});
      assert.equal(await page.locator('.multipcm-monitor .fm-channels button').count(),56);
      await page.locator('#chipMonitorTabs').getByText('MultiPCM 1',{exact:true}).click();
      const monitor=page.locator('.multipcm-monitor').first();
      await monitor.locator('.fm-channels button').last().click();
      await monitor.locator('.multipcm-plots canvas').last().waitFor({state:'visible'});
      assert.match(await monitor.locator('dl').innerText(),/15 \/ 0 \/ 0 \/ 0 \/ 15/);
      const markers=canvas=>canvas.evaluate(c=>{
        const ctx=c.getContext('2d');
        return [0,c.width/4].map(x=>[...ctx.getImageData(x,2,1,1).data].slice(0,3));
      });
      const colors=[[124,236,255],[255,190,100]];
      assert.deepEqual(await markers(monitor.locator('.multipcm-plots canvas').first()),colors);
      await monitor.locator('input').check();
      assert.deepEqual(await markers(monitor.locator('table canvas').last()),colors);
      await monitor.locator('input').uncheck();
      await monitor.locator('.fm-channels button').first().click();
      assert.equal(await monitor.locator('.multipcm-plots canvas:visible').count(),0);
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
        await page.locator("#operatorInfoTab").click();
        await page.locator("#playButton").click();
        await page.waitForFunction(()=>window.outputProbes.some(probe=>{
          const pcm=new Float32Array(probe.fftSize);
          probe.getFloatTimeDomainData(pcm);
          return pcm.some(x=>Math.abs(x)>.001);
        }));
        console.log(engine.name(),'audio detected, local VGZ samples:',await panel.locator('select option').count());
      }
      assert.deepEqual(errors,[]);
      console.log(engine.name(),'VGZ, dual MultiPCM + YM3438, 56 voice buttons and instrument list OK');
    }finally{await browser.close();}
  }
}finally{server.close();}
