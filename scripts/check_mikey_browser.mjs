// SPDX-License-Identifier: BSD-3-Clause
import {chromium,webkit} from 'playwright';
import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import assert from 'node:assert/strict';

import {pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
const flat=process.argv[2];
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
      const commands=[0x40,32,77,0x40,33,1,0x40,36,70,0x40,37,0x1c,0x61,255,255,0x61,255,255,0x66];
      const buffer=Buffer.alloc(256+commands.length);
      buffer.write('Vgm ');
      buffer.writeUInt32LE(buffer.length-4,4);
      buffer.writeUInt32LE(0x172,8);
      buffer.writeUInt32LE(204,0x34);
      buffer.writeUInt32LE(16000000,0xe4);
      buffer.writeUInt32LE(131070,0x18);
      buffer.set(commands,256);
      const inputs=[{name:'mikey.vgm',mimeType:'application/octet-stream',buffer}];
      const root=process.argv[3];
      if(root)for(const name of (await readdir(root)).sort()){
        if(/\.zip$/i.test(name))inputs.push(join(root,name));
      }
      for(const input of inputs){
        if(typeof input==='string')await page.reload();
        await page.locator('#fileInput').setInputFiles(input);
        await page.waitForFunction(()=>!document.querySelector('#playButton').disabled);
        const toggles=page.locator('[data-part-id="mikey"]');
        assert.equal(await toggles.count(),4);
        for(const expected of [1,4]){
          await toggles.first().dispatchEvent('click',{shiftKey:true});
          assert.equal(await page.locator('[data-part-id="mikey"][aria-pressed="true"]').count(),expected);
        }
        await page.locator('#operatorInfoTab').click();
        const tab=page.locator('#chipMonitorTabs').getByText('Mikey',{exact:true});
        if(await tab.isVisible())await tab.click();
        await page.locator('.mikey-monitor table').waitFor({state:'visible'});
        assert.equal(await page.locator('.mikey-monitor tbody tr').count(),4);
        await page.locator('#playButton').click();
        await page.waitForFunction(()=>window.outputProbes.some(probe=>{
          const pcm=new Float32Array(probe.fftSize);
          probe.getFloatTimeDomainData(pcm);
          return pcm.some(x=>Math.abs(x)>.001);
        }));
        await page.waitForFunction(()=>Array.from(document.querySelectorAll('.mikey-monitor tbody tr')).some(row=>Number(row.cells[5].textContent)!==0));
        await page.locator('#stopButton').click();
        console.log(engine.name(),input.name??input,'OK');
      }
      assert.deepEqual(errors,[]);
    }finally{await browser.close();}
  }
}finally{server.close();}
