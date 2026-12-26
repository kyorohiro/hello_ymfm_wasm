// SPDX-License-Identifier: BSD-3-Clause
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const root=path.resolve(__dirname,'../docs');
const server=require('node:http').createServer(async(req,res)=>{
  try{
    const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
    if(!file.startsWith(root+path.sep))throw Error();
    const type={'.html':'text/html','.js':'text/javascript','.wasm':'application/wasm'}[path.extname(file)];
    if(!type)throw Error();
    const data=await fs.readFile(file);res.writeHead(200,{'Content-Type':type});res.end(data);
  }catch{res.writeHead(404);res.end();}
});
async function check(engine){
  const browser=await engine.launch();
  try{
    const page=await browser.newPage({viewport:{width:390,height:780}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(8000);
    await page.addInitScript(()=>{
      const original=AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start=function(...args){
        this.disconnect();
        const pcm=this.buffer.getChannelData(0);
        window.changed=window.previous?.some((v,i)=>pcm[i]!==v);
        window.previous=pcm.slice(0,4096);
        window.activeSides=[0,1].map(ch=>this.buffer.getChannelData(ch).some(x=>Math.abs(x)>.0001));
        window.good=pcm.every(Number.isFinite)&&pcm.some(x=>Math.abs(x)>.0001);
        return original.apply(this,args);
      };
    });
    await page.goto('http://127.0.0.1:'+server.address().port+'/synth-square-gb-sd/index.html');
    const buffer=Buffer.alloc(144);
    buffer.set([71,66,83,1,1,1,0,4,0,4,16,4,254,255]);
    buffer.set([62,128,224,18,62,128,224,20,201],112);
    buffer.set([4,120,224,19,201],128);
    await page.setInputFiles('#file',{name:'counter.gbs',mimeType:'application/octet-stream',buffer});
    await page.waitForSelector('#rows tr');
    assert.equal(await page.locator('#rows tr').count(),4);
    assert.equal(await page.locator('#changes tr').count(),128);
    await page.click('[data-panel=sequence]');
    await page.fill('#hex','E0 01 D3 FF');await page.selectOption('#channel','3');
    assert.match(await page.textContent('#listing'),/OCTAVE 3/);
    await page.fill('#hex','E7 8F FF');
    await page.selectOption('#profile','ffa');
    assert.match(await page.textContent('#listing'),/SELF LOOP/);
    await page.selectOption('#profile','ffl2');
    assert.match(await page.textContent('#listing'),/0001 +8F +REST/);
    await page.selectOption('#channel','2');
    assert.match(await page.textContent('#listing'),/TEMPO \$8F/);
    await page.click('#loopLab summary');
    assert.equal(await page.locator('#flowRows tr').count(),10);
    assert.match(await page.textContent('#flowStatus'),/END/);
    await page.fill('#flowBytes','E3 03 EA 06 9F FF');
    await page.selectOption('#profile','ffa');
    assert.match(await page.textContent('#flowStatus'),/Counters retained after END · INIT → 0 \/ 0/);
    await page.selectOption('#profile','ffl2');
    assert.match(await page.textContent('#flowStatus'),/Last END at PLAY 9 · Counter reset at PLAY 10 · INIT → 0 \/ 10/);
    await page.fill('#flowBytes','BF E9 00 50 FF');
    for(const [profile,count] of [['ffa',513],['ffl2',21]]){
      await page.selectOption('#profile',profile);
      assert.equal(await page.locator('#flowRows tr').count(),count);
    }
    await page.fill('#flowBytes','EA 02 E3 03 90 E2 04 50 E9 02 50 FF');
    assert.equal(await page.locator('#flowRows tr').count(),18);
    assert.match(await page.textContent('#flowRows'),/REPEAT 2 E9 02 50/);
    assert.equal(await page.locator('#flowRows tr').nth(8).locator('td').nth(6).textContent(),'2 → 1');
    for(const [value,sides] of [['00',[false,false]],['01',[false,true]],['02',[true,false]],['03',[true,true]]]){
      await page.fill('#flowBytes','E6 '+value+' 90 FF');
      await page.click('#flowPlay');
      await page.waitForFunction(()=>window.good!==undefined);
      assert.deepEqual(await page.evaluate(()=>window.activeSides),sides);
      await page.evaluate(()=>{delete window.good;});
    }
    assert.match(await page.textContent('#flowRows'),/NR51=[$]FF/);
    await page.fill('#flowBytes','E6 04 90 FF');
    assert.match(await page.textContent('#flowStatus'),/Unverified E6/);
    await page.check('#pair');
    for(const id of ['#flowBytes','#oneBytes'])await page.fill(id,'90 E0 07 51 9E 90 FF');
    assert.match(await page.textContent('#flowRows'),/[$]5107 · next volume update/);
    assert.match(await page.textContent('#flowRows'),/[$]5107 · next note/);
    await page.click('#flowPlay');
    await page.waitForFunction(()=>window.good===true);
    await page.evaluate(()=>{delete window.good;});
    await page.uncheck('#pair');
    await page.fill('#flowBytes','90 E0 00 52 9E FF');
    await page.click('#flowPlay');
    assert.match(await page.textContent('#flowSound'),/outside the volume bank/);
    await page.fill('#flowBytes','90 E4 07 52 8E FF');
    assert.match(await page.textContent('#flowRows'),/VIBRATO E4 07 52 · [$]5207/);
    await page.click('#flowPlay');
    await page.waitForFunction(()=>window.good===true);
    await page.evaluate(()=>{delete window.good;});
    await page.fill('#flowBytes','90 E4 00 53 8E FF');
    await page.click('#flowPlay');
    assert.match(await page.textContent('#flowSound'),/outside the vibrato bank/);
    await page.fill('#flowBytes','D2 90 D8 90 9C FF');
    for(const value of ['$60B','$706','$783'])assert((await page.textContent('#flowRows')).includes(value));
    await page.click('#flowPlay');
    await page.waitForFunction(()=>window.good!==undefined);
    assert(await page.evaluate(()=>window.good));
    await page.click('#flowStop');
    assert.equal(await page.textContent('#flowSound'),'');
    await page.evaluate(()=>{delete window.good;});
    await page.check('#pair');
    await page.fill('#oneBytes','E5 40 D2 80 80 FF');
    assert.match(await page.textContent('#flowStatus'),/CH1 · END/);
    await page.click('#flowPlay');
    await page.waitForFunction(()=>window.good!==undefined);
    assert(await page.evaluate(()=>window.good));
    await page.evaluate(()=>{delete window.good;});
    assert(await page.evaluate(()=>window.changed));
    await page.check('#waveOn');
    assert.match(await page.textContent('#flowStatus'),/CH3 · END/);
    await page.click('#flowPlay');
    await page.waitForFunction(()=>window.good!==undefined);
    assert(await page.evaluate(()=>window.good&&window.changed));
    await page.evaluate(()=>{delete window.good;});
    await page.fill('#waveBytes','E8 20 55 E0 40 80 FF');
    await page.click('#flowPlay');
    assert.match(await page.textContent('#flowSound'),/wave bank/);
    await page.uncheck('#waveOn');
    await page.fill('#oneBytes','E1 00 50');
    assert.match(await page.textContent('#flowStatus'),/CH1 · Read outside/);
    await page.uncheck('#pair');
    await page.fill('#flowBytes','E1 00 50');
    assert.match(await page.textContent('#flowStatus'),/Repeated state/);
    await page.click('#flowPlay');
    assert.match(await page.textContent('#flowSound'),/finite sequence/);
    await page.fill('#base','5001');
    assert.match(await page.textContent('#flowStatus'),/outside/);
    assert.equal(await page.locator('#flowRows tr').count(),0);
    await page.fill('#flowBytes','FF');
    assert.equal(await page.locator('#flowRows tr').count(),1);
    await page.click('[data-panel=tables]');
    assert.match(await page.textContent('#updates'),/9E · Continue—/);
    assert.match(await page.textContent('#updates'),/9F · RestNR23=FF → NR24=07/);
    assert.match(await page.textContent('#updates tr:nth-child(2)'),/NR23=05 → NR24=07 → NR22=F2 → NR24=87/);
    assert.match(await page.textContent('#pitchSummary'),/First shift at PLAY 3 .*E4 offsets -1 to 1 · Table loop 12 PLAY/);
    await page.fill('#levels','01 F2 FF 00');
    assert.match(await page.textContent('#updates'),/Table · DAC offNR22=00/);
    await page.fill('#levels','01 F2 00 00');
    assert.equal(await page.locator('#updates tr').count(),0);
    assert.match(await page.textContent('#previewStatus'),/Truncated/);
    assert.equal(await page.textContent('#pitchSummary'),'');
    await page.fill('#levels','FF 82');
    await page.fill('#fragment','C0 80');
    assert.match(await page.textContent('#pitchSummary'),/No pitch shift · No E4 write/);
    await page.fill('#tempo','24');
    assert.match(await page.textContent('#updates'),/80 · NoteNR22=82 → NR23=06 → NR24=8721[0-9.]+ msTable/);
    await page.fill('#tempo','128');
    await page.fill('#fragment','90 E7 40 9E E7 80 8E');
    assert.match(await page.textContent('#updates'),/E7 40 · Tempo 64/);
    assert.equal(await page.locator('#updates tr:last-child td:first-child').textContent(),'37');
    await page.fill('#fragment','C0 E7 00 9E E7 80 8E');
    assert.match(await page.textContent('#previewStatus'),/waiting for next tick/);
    assert.doesNotMatch(await page.textContent('#updates'),/FF · End|E7 80/);
    await page.fill('#fragment','90 E7');
    assert.match(await page.textContent('#previewStatus'),/Expected E7/);
    assert.equal(await page.textContent('#pitchSummary'),'');
    await page.click('[data-panel=patch]');await page.click('#play');
    await page.waitForFunction(()=>window.good!==undefined||!['','Preparing APU…'].includes(document.querySelector('#sound').textContent));
    assert(await page.evaluate(()=>window.good),await page.textContent('#sound'));
    await page.click('#stop');
    assert.deepEqual(errors,[]);
    console.log(engine.name(),'PASS');
  }finally{await browser.close();}
}
server.listen(0,'127.0.0.1',async()=>{
  try{for(const engine of [chromium,webkit])await check(engine);}
  catch(e){console.error(e);process.exitCode=1;}
  finally{server.close();}
});
