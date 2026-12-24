// SPDX-License-Identifier: BSD-3-Clause
import {chromium,webkit} from 'playwright';
import {createServer} from 'node:http';
import {openMusicArchive} from '../docs/vgm_analyzer/archive_import.js';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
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
      for(const [name,entry,active] of [
        ['Hill_Climber_(Irem_M102).zip','01 ',true],
        ['Hook_(Irem_M92).zip','01 ',true],
        ['Mystic_Riders_(Irem_M92).zip','02 ',false],
      ]){
        const archive=new File([await readFile(join(process.argv[2],name))],name);
        const files=await openMusicArchive(archive,0,/\.vg[zm]$/i);
        const file=files.find(f=>f.name.startsWith(entry));
        await page.reload();
        await page.locator('#fileInput').setInputFiles({name:file.name,mimeType:'application/gzip',buffer:Buffer.from(await file.arrayBuffer())});
        await page.waitForFunction(()=>!document.querySelector('#playButton').disabled);
        const toggles=page.locator('[data-part-id="ga20"]');
        assert.equal(await toggles.count(),active?4:0);
        if(active){
          await toggles.first().dispatchEvent('click',{shiftKey:true});
          assert.equal(await page.locator('[data-part-id="ga20"][aria-pressed="true"]').count(),1);
          await toggles.first().dispatchEvent('click',{shiftKey:true});
          assert.equal(await page.locator('[data-part-id="ga20"][aria-pressed="true"]').count(),4);
          await page.locator('#operatorInfoTab').click();
          const tab=page.locator('#chipMonitorTabs').getByText('GA20',{exact:true});
          if(await tab.isVisible())await tab.click();
          const monitor=page.locator('.ga20-monitor');
          await monitor.locator('input').check();
          assert.equal(await monitor.locator('tbody tr').count(),4);
          await page.locator('#tfiInfoTab').click();
          const instrument=page.locator('button[aria-controls="ga20Instrument0"]');
          if(await instrument.isVisible())await instrument.click();
          const panel=page.locator('#ga20Instrument0');
          await panel.locator('canvas').waitFor({state:'visible'});
          const [download]=await Promise.all([
            page.waitForEvent('download'),panel.getByText('Download WAV',{exact:true}).click()
          ]);
          const wav=await readFile(await download.path());
          assert.equal(wav.toString('ascii',0,4),'RIFF');
          assert.equal(wav.readUInt32LE(40),wav.length-44);
          assert.ok(wav.length>44);
          await download.delete();
        }else assert.equal(await page.locator('button[aria-controls="ga20Instrument0"]').count(),0);
        await page.locator('#operatorInfoTab').click();
        await page.locator('#playButton').click();
        await page.waitForFunction(()=>window.outputProbes.some(probe=>{
          const pcm=new Float32Array(probe.fftSize);
          probe.getFloatTimeDomainData(pcm);
          return pcm.some(x=>Math.abs(x)>.001);
        }));
        console.log(engine.name(),name,'OK');
      }
      // Exercise the ZIP loader and natural end transition, not manual track changes.
      await page.reload();
      await page.locator('#fileInput').setInputFiles(join(process.argv[2],'Hill_Climber_(Irem_M102).zip'));
      await page.waitForFunction(()=>document.querySelector('#playlistSummary').innerText.includes('7 tracks') &&
        !document.querySelector('#playButton').disabled);
      await page.locator('#playlistList button').nth(2).click();
      await page.locator('#operatorInfoTab').click();
      for(const track of ['03 BGM 02.vgz','04 BGM 03.vgz','05 BGM 04.vgz','06 BGM 05.vgz']){
        const result=await page.waitForFunction(name=>{
          const error=document.querySelector('#playbackError');
          if(!error.hidden && error.textContent)return error.textContent;
          return document.querySelector('#playlistList [aria-current=true]')?.textContent===name &&
            Number(document.querySelector('#playbackSeek').value)>0;
        },track,{timeout:30000});
        assert.equal(await result.jsonValue(),true,track);
      }
      // Playback and PCM monitors must not load differently cached VGM parsers.
      const parsers=await page.evaluate(()=>performance.getEntriesByType('resource')
        .map(r=>r.name).filter(name=>new URL(name).pathname.endsWith('/ym2612vgm.js')));
      assert.equal(new Set(parsers).size,1,parsers.join(', '));
      console.log(engine.name(),'Hill Climber playlist 03 → 06 OK');
      assert.deepEqual(errors,[]);
    }finally{await browser.close();}
  }
}finally{server.close();}
