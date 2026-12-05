// SPDX-License-Identifier: BSD-3-Clause
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const http=require('node:http');
const {chromium}=require('playwright');

async function main() {
  const browser=await chromium.launch({args:['--mute-audio']});
  const server=http.createServer();
  try {
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',d=>d.accept());
    server.on('request',async (req,res)=>{
      try {
        const pathname=new URL(req.url,'http://localhost').pathname;
        if (!['/synth-gba-mp2k/','/playground/'].some(prefix=>pathname.startsWith(prefix))) throw Error();
        const file=path.join(__dirname,'../docs',pathname);
        let body=await fs.readFile(file);
        if (file.endsWith('/worklet.mjs')) {
          // Tap the production render's two integer FIFOs before host resampling.
          body=body.toString().replace('let cursor = 0;',
            'this.port.postMessage({capture:[this.a.slice(0,count),this.b.slice(0,count)]}); let cursor = 0;').replace('if (currentFrame >= this.nextPosition)',
              'this.port.postMessage({pcmVoices:this.chip.slots.filter(v=>v && !v.releasing).map(v=>[v.sample?.wav,v.playKey]),squarePeak:this.psg.some(ch=>ch.state) ? Math.max(...left) : 0}); if (currentFrame >= this.nextPosition)');
        }
        res.setHeader('Content-Type',file.endsWith('.html')?'text/html':
          file.endsWith('.css')?'text/css':file.endsWith('.webp')?'image/webp':'application/javascript');
        res.end(body);
      } catch {res.writeHead(404).end();}
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    await page.addInitScript(()=>{
      window.pcm=[[],[]];
      window.AudioWorkletNode=class extends AudioWorkletNode {
        constructor(...args) {
          super(...args);
          const target=window.pcm;
          this.port.addEventListener('message',({data})=>{
            if (data.type==='squareState' && data.square===4) window.kitNoise=data.state?.nr43;
            if (data.type==='squareState' && data.square===3) {
              window.soundingWave=data.state?.points;
              window.waveStage=data.state?.stage;
              window.waveKey=data.state?.key;
            }
            if (data.pcmVoices) {window.pcmVoices=data.pcmVoices;window.voiceReports=(window.voiceReports ?? 0)+1;}
            if ('squarePeak' in data) window.squarePeak=data.squarePeak;
            if (data.capture) data.capture.forEach((samples,i)=>target[i].push(...samples));
          });
        }
      };
    });
    await page.goto('http://127.0.0.1:'+server.address().port+'/synth-gba-mp2k/index.html');
    const tab=name=>page.locator('#top-tabs [data-panel='+name+']').click();
    await page.waitForFunction(()=>!document.querySelector('#import').disabled);
    assert.ok(await page.locator('#wave').isVisible());
    await tab('adsr');
    assert.ok(await page.locator('#adsr').isVisible());
    assert.ok(await page.locator('#wave').isHidden());
    await page.keyboard.down('a');
    await page.waitForFunction(()=>document.querySelector('#envelope-stage').textContent==='sustain');
    await page.getByRole('button',{name:'Decrease sustain'}).click();
    const sustain=Number(await page.getByLabel('sustain',{exact:true}).inputValue());
    await page.waitForFunction(value=>document.querySelector('#envelope-meter').value===value,sustain);
    await page.keyboard.up('a');
    await tab('pcm');
    assert.ok(await page.locator('#adsr').isHidden());
    await page.reload(); // Start the FIFO comparison with a fresh reverb buffer.
    await page.waitForFunction(()=>!document.querySelector('#import').disabled);
    assert.equal(Number(await page.getByLabel('sustain',{exact:true}).inputValue()),sustain);
    const wav=await page.evaluate(async()=>{
      const {demoFiles}=await import('./pcm-demo.mjs');
      return [...new Uint8Array(demoFiles().get('demo-bell.wav'))];
    });
    await page.locator('#import').setInputFiles({name:'my-bell.wav',mimeType:'audio/wav',buffer:Buffer.from(wav)});
    await page.waitForFunction(()=>document.querySelector('#sample-name').textContent==='my-bell.wav');
    const fields={'#root':'58','#start':'37','#end':'680','[aria-label="attack"]':'76',
      '[aria-label="decay"]':'203','[aria-label="sustain"]':'141','[aria-label="release"]':'128'};
    await page.locator('#loop').check();
    for (const [selector,value] of Object.entries(fields)) {
      if (selector.includes('attack')) await tab('adsr');
      await page.locator(selector).fill(value);await page.locator(selector).press('Tab');
    }
    const code=`const chip=await useSoundChip('mp2k');
chip.setReverb(0);chip.setPreset(CH1,'/my-bell.wav.json');chip.setPan(CH1,42);
await chip.scheduleNotes([{frame:0,track:CH1,note:60},{frame:6,track:CH1,note:67},
  {frame:11,track:CH1,note:60,off:true},{frame:18,track:CH1,note:67,off:true}]);`;
    const openCode=()=>page.locator('#bottom-tabs [data-panel=code]').click();
    await openCode();
    await page.locator('#code').fill(code);
    async function render() {
      await page.locator('#run').click();
      await page.waitForFunction(()=>document.querySelector('#status').textContent!=='Running');
      assert.equal(await page.locator('#status').textContent(),'Done');
      await page.waitForFunction(()=>window.pcm[0].some(Boolean) &&
        window.pcm.every(ch=>ch.length>6000 && !ch.slice(-900).some(Boolean)));
      return page.evaluate(()=>{
        const [a,b]=window.pcm;
        const audible=(_,i)=>a[i]!==0 || b[i]!==0;
        const start=a.findIndex(audible),end=a.findLastIndex(audible)+1;
        return [a.slice(start,end),b.slice(start,end)];
      });
    }
    await tab('lfo');
    await page.locator('#lfo-speed').fill('16');
    await page.locator('#lfo-depth').fill('8');
    const before=await render();
    assert.ok(before[0].length>18*224);assert.notDeepEqual(before[0],before[1]);
    await page.getByLabel('Menu',{exact:true}).click();
    const downloaded=page.waitForEvent('download');
    await page.locator('#export-cassette').click();
    const zip=await fs.readFile(await (await downloaded).path());
    const original=await page.evaluate(async bytes=>{
      const {loadPlaygroundCassette}=await import('../playground/playground_cassette.js');
      const archive=await loadPlaygroundCassette(Uint8Array.from(bytes));
      return [...archive.files.get('files/my-bell.wav')];
    },[...zip]);
    assert.deepEqual(original,wav);
    await page.getByLabel('Menu',{exact:true}).click();
    await page.locator('#new-cassette').click();
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
    assert.equal(await page.getByRole('button',{name:'my-bell.wav',exact:true}).count(),0);
    assert.notEqual(await page.locator('#code').inputValue(),code);
    await page.locator('#cassette-file').setInputFiles({name:'test.zip',mimeType:'application/zip',buffer:zip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('#sample-name').textContent==='my-bell.wav');
    for (const [selector,value] of Object.entries(fields)) assert.equal(await page.locator(selector).inputValue(),value);
    assert.equal(await page.locator('#loop').isChecked(),true);
    assert.equal(await page.locator('#code').inputValue(),code);
    await tab('lfo');
    assert.equal(await page.locator('#lfo-speed').inputValue(),'16');
    assert.equal(await page.locator('#lfo-depth').inputValue(),'8');
    await tab('pcm');
    const restoredWav=await page.evaluate(async()=>{
      const db=await new Promise((resolve,reject)=>{
        const req=indexedDB.open('tetorica-gba-mp2k-files');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
      });
      try {
        const data=await new Promise((resolve,reject)=>{
          const req=db.transaction('files').objectStore('files').get('my-bell.wav');
          req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
        });
        return [...new Uint8Array(data)];
      } finally {db.close();}
    });
    assert.deepEqual(restoredWav,wav);
    await openCode();
    const after=await render();assert.deepEqual(after,before);assert.deepEqual(errors,[]);
    console.log('Cassette round trip: WAV, settings, Code and '+after[0].length+' stereo sample pairs match through release.');
    const sampleName='私の ベル "A".wav';
    await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(page.url()).origin});
    await page.locator('#import').setInputFiles({name:sampleName,mimeType:'audio/wav',buffer:Buffer.from(wav)});
    await page.waitForFunction(name=>document.querySelector('#sample-name').textContent===name,sampleName);
    await page.locator('#root').fill('62');await page.locator('#root').press('Tab');
    await page.locator('#copy-preset-js').click();
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Preset JavaScript copied.');
    const snippet=await page.evaluate(()=>navigator.clipboard.readText());
    assert.ok(snippet.includes(JSON.stringify('/'+sampleName+'.json')));
    assert.ok(snippet.includes('pcm.noteOn(CH1, 62)'));
    await page.getByRole('button',{name:'Reed',exact:true}).click();
    await page.locator('#code').fill(snippet);
    await page.locator('#run').click();
    await page.waitForFunction(name=>[...document.querySelectorAll('.voice.active b')].some(b=>b.textContent.includes(name)),sampleName);
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Done');
    assert.deepEqual(errors,[]);
    await page.locator('#playhead').waitFor({state:'hidden'});
    await page.getByRole('button',{name:sampleName,exact:true}).click();
    await page.locator('#loop').check();
    await tab('adsr');
    await page.locator('[aria-label="release"]').fill('240');
    await page.locator('[aria-label="release"]').press('Tab');
    await tab('pcm');
    await page.getByRole('button',{name:sampleName,exact:true}).focus();
    await page.keyboard.down('a');
    await page.locator('#playhead').waitFor({state:'visible'});
    const left=await page.locator('#playhead').evaluate(el=>el.style.left);
    await page.waitForFunction(first=>document.querySelector('#playhead').style.left!==first,left);
    await page.waitForFunction(()=>document.querySelector('#envelope-stage').textContent==='sustain');
    assert.equal(await page.locator('#envelope-meter').evaluate(m=>m.value),164);
    await page.keyboard.up('a');
    await page.waitForFunction(()=>document.querySelector('#envelope-stage').textContent==='release');
    const firstRelease=await page.evaluate(()=>({
      level:document.querySelector('#envelope-meter').value,
      left:document.querySelector('#playhead').style.left
    }));
    await page.waitForFunction(first=>{
      const bar=document.querySelector('#envelope-meter'),cursor=document.querySelector('#playhead');
      return !cursor.hidden && cursor.style.left!==first.left && bar.value>0 && bar.value<first.level &&
        document.querySelector('#envelope-value').textContent===String(bar.value);
    },firstRelease);
    await page.locator('#playhead').waitFor({state:'hidden'});
    assert.equal(await page.locator('#envelope-stage').textContent(),'idle');
    assert.equal(await page.locator('#envelope-meter').evaluate(m=>m.value),0);
    await page.locator('#run').click();
    await page.locator('#playhead').waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelector('#envelope-meter').value>0);
    await page.locator('#playhead').waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    console.log('Keyboard and Code show the selected WAV cursor and clear it after release.');
    await page.locator('#example').selectOption('loop-bass');
    await page.locator('#run').click();
    for (const mode of ['Pitched','Fixed']) {
      for (const note of ['C3','C4']) {
        await page.waitForFunction(([mode,note])=>
          document.querySelector('#sample-name').textContent==='demo-loop-bass.wav' &&
          document.querySelector('#voice-rate').textContent===mode &&
          !document.querySelector('#playhead').hidden &&
          [...document.querySelectorAll('.voice.active b')].some(b=>b.textContent.startsWith(note+' ·')),
          [mode,note]);
      }
      await page.waitForFunction(()=>document.querySelector('#envelope-stage').textContent==='release');
    }
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Done');
    assert.deepEqual(errors,[]);
    const choose=id=>page.locator('#tracks').getByRole('button',{name:id,exact:true}).click();
    await choose('CH5');
    await page.getByRole('button',{name:'demo-loop-bass.wav',exact:true}).click();
    await page.keyboard.down('a');await page.keyboard.down('d');
    await page.waitForFunction(()=>[...document.querySelectorAll('.voice.active b')].filter(b=>b.textContent.includes('CH5')).length===2);
    await choose('CH6');
    assert.equal(await page.locator('#sample-name').textContent(),'Reed');
    await page.keyboard.up('a');await page.keyboard.up('d');
    await page.waitForFunction(()=>!document.querySelector('.voice.active'));
    await choose('CH5');assert.equal(await page.locator('#sample-name').textContent(),'demo-loop-bass.wav');
    await choose('AUTO');
    await page.locator('#code').fill(`const p=await useSoundChip("mp2k");
      p.setPreset(CH7,"/demo-bell.wav.json");p.setPan(CH7,17);
      await p.scheduleNotes([{frame:0,track:CH7,note:60},{frame:20,track:CH7,note:60,off:true}]);`);
    await page.locator('#run').click();
    await page.waitForFunction(()=>document.querySelector('#track-name').textContent==='CH7' &&
      document.querySelector('#sample-name').textContent==='demo-bell.wav');
    assert.match(await page.locator('#track-controls').textContent(),/Pan 17/);
    await page.locator('#code-mode').click();
    assert.deepEqual(await page.locator('#top-tabs button').allTextContents(),['Code','PCM','PSG','ADSR','LFO','Voice Group','Keyboard']);
    await page.locator('#top-tabs [data-panel=group]').click();
    assert.match(await page.locator('#assignments button').nth(4).textContent(),/demo-loop-bass.wav/);
    await page.locator('#group-square').click();
    await tab('adsr');
    assert.equal(await page.locator('#sq-sustain').inputValue(),'15');
    for (const [field,value] of Object.entries({attack:1,decay:2,sustain:5,release:3}))
      await page.locator('#sq-'+field).fill(String(value));
    await tab('psg');
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.squarePeak>0);
    await tab('adsr');
    await page.waitForFunction(()=>document.querySelector('#square-env-state').textContent==='sustain · 4/15');
    await page.locator('#sq-sustain').fill('8');
    await page.waitForFunction(()=>document.querySelector('#square-env-state').textContent==='sustain · 6/15');
    await tab('psg');
    await page.getByRole('button',{name:'25%',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'25%',exact:true}).getAttribute('aria-pressed'),'true');
    await page.waitForFunction(()=>document.querySelector('#square-state').textContent.includes('25%'));
    await page.keyboard.up('a');
    await page.waitForFunction(()=>document.querySelector('#square-env-state').textContent.startsWith('release'));
    await page.waitForFunction(()=>window.squarePeak===0 && document.querySelector('#square-env-state').textContent==='Idle');
    await page.locator('#sweep-period').fill('1');
    await page.locator('#sweep-shift').fill('1');
    await page.keyboard.down('a');
    await page.waitForFunction(()=>document.querySelector('#square-state').textContent.includes('Sweep overflow') && window.squarePeak===0);
    await page.keyboard.up('a');
    await tab('group');
    await page.locator('#group-square2').click();
    await tab('psg');
    assert.equal(await page.locator('#psg-name').textContent(),'Square 2');
    assert.ok(await page.locator('#square-sweep').isHidden());
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.squarePeak>0);
    await page.keyboard.up('a');
    await page.waitForFunction(()=>window.squarePeak===0 && document.querySelector('#square-state').textContent==='Idle');
    await tab('group');
    await page.locator('#group-wave').click();
    await tab('psg');
    assert.equal(await page.locator('#psg-name').textContent(),'Wave');
    const waveCanvas=page.locator('#square-wave');
    const drawing=()=>waveCanvas.evaluate(c=>c.toDataURL());
    const stairs=await drawing();
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.squarePeak>0);
    await page.locator('#wave-triangle').click();
    assert.notEqual(await drawing(),stairs);
    assert.ok(await page.locator('#wave-playing').isVisible());
    const bounds=await waveCanvas.boundingBox();
    await page.mouse.move(bounds.x+1,bounds.y+1);
    await page.mouse.down();
    await page.mouse.move(bounds.x+bounds.width-1,bounds.y+bounds.height-1);
    await page.mouse.up();
    const custom=Array.from({length:32},(_,i)=>Math.round(15-15*i/31));
    assert.deepEqual(await page.evaluate(()=>window.soundingWave),Array.from({length:32},(_,i)=>i>>1));
    assert.equal(await page.locator('#wave-point').textContent(),'Point 32/32 · 0/15');
    await page.keyboard.up('a');
    await page.waitForFunction(()=>document.querySelector('#square-state').textContent==='Idle');
    assert.notEqual(await drawing(),stairs);
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.soundingWave?.[0]===15);
    assert.deepEqual(await page.evaluate(()=>window.soundingWave),custom);
    await page.keyboard.up('a');
    await page.getByLabel('Menu',{exact:true}).click();
    const waveDownload=page.waitForEvent('download');
    await page.locator('#export-cassette').click();
    const waveZip=await fs.readFile(await (await waveDownload).path());
    await page.locator('#wave-stairs').click();
    await page.locator('#cassette-file').setInputFiles({name:'wave.zip',mimeType:'application/zip',buffer:waveZip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    await tab('psg');
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.soundingWave?.[0]===15);
    assert.deepEqual(await page.evaluate(()=>window.soundingWave),custom);
    await page.keyboard.up('a');
    await tab('adsr');
    assert.equal(await page.locator('#sq-sustain').inputValue(),'8');
    await page.locator('#sq-release').fill('3');
    await page.keyboard.down('a');
    await page.waitForFunction(()=>document.querySelector('#square-env-state').textContent.includes('0x40'));
    await page.locator('#sq-sustain').fill('5');
    await page.waitForFunction(()=>document.querySelector('#square-env-state').textContent.includes('0x60'));
    await page.waitForFunction(()=>window.squarePeak>0);
    await page.keyboard.up('a');
    await page.waitForFunction(()=>document.querySelector('#square-env-state').textContent.startsWith('release'));
    await tab('group');
    await page.locator('#group-noise').click();
    await tab('psg');
    await page.locator('#noise-7').click();
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.squarePeak>0 && document.querySelector('#square-state').textContent.includes('NR43'));
    await page.keyboard.up('a');
    await tab('group');
    await page.locator('#group-pcm').click();
    assert.equal(await page.locator('#sample-name').textContent(),'demo-bell.wav');
    await page.getByText('code/',{exact:true}).click();
    await page.getByRole('button',{name:'noise.js',exact:true}).click();
    await page.locator('#run').click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Done');
    await page.locator('#code').fill(`const p=await useSoundChip("mp2k");
      p.setSquare2(CH7,2);p.setPitchLfo(CH7,17,32);p.noteOn(CH7,67);
      await sleep(0.15);p.setPitchLfo(CH7,17,0);p.noteOff(CH7);`);
    await page.locator('#run').click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Done');
    assert.equal(await page.locator('#lfo-speed').inputValue(),'17');
    assert.equal(await page.locator('#lfo-depth').inputValue(),'0');
    await page.getByRole('button',{name:'tail.js',exact:true}).click();
    assert.equal(await page.locator('#example').inputValue(),'tail');
    assert.ok(await page.locator('#code').isVisible());
    await page.locator('#files-toggle').click();
    await page.getByLabel('Menu',{exact:true}).click();
    assert.ok(await page.locator('#import-cassette').isVisible());
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#import-cassette').isHidden());
    await tab('group');
    await page.locator('#group-wave').click();
    await tab('psg');
    await page.locator('#wave-triangle').click();
    await page.locator('#split-lower').selectOption('demo-bass.wav');
    await page.locator('#create-wave-split').click();
    await tab('group');
    assert.match(await page.locator('#split-editor').textContent(),/B3 · demo-bass.wav[\s\S]*C4[\s\S]*PSG Wave/);
    await tab('keyboard');
    await page.locator('#key-base').selectOption('48');
    await page.keyboard.down('j');
    await page.keyboard.down('k');
    await page.waitForFunction(()=>window.soundingWave?.[15]===15 && window.pcm[0].slice(-224).some(Boolean));
    await page.keyboard.up('j');
    await page.waitForFunction(()=>window.soundingWave?.[15]===15 && !window.pcm[0].slice(-448).some(Boolean));
    await tab('group');
    await page.locator('#split-up').click();
    await page.locator('#split-up').click();
    assert.equal(await page.locator('#split-note').textContent(),'D4');
    assert.match(await page.locator('#split-ranges button').nth(0).textContent(),/C#4 · demo-bass/);
    const boundaryReport=await page.evaluate(()=>window.voiceReports);
    await page.waitForFunction(n=>window.voiceReports>=n+4,boundaryReport);
    assert.equal(await page.evaluate(()=>window.soundingWave?.[15]),15);
    await page.keyboard.up('k');
    await page.waitForFunction(()=>!window.soundingWave);
    await page.keyboard.down('k');
    await page.waitForFunction(()=>window.pcmVoices.some(([wav,key])=>wav==='demo-bass.wav' && key===60));
    await page.keyboard.up('k');
    await tab('keyboard');
    await page.locator('#key-base').selectOption('60');
    await page.keyboard.down('w');
    await page.keyboard.down('s');
    await page.waitForFunction(()=>window.pcmVoices.some(([wav,key])=>wav==='demo-bass.wav' && key===61) && window.soundingWave?.[15]===15);
    await tab('group');
    await page.locator('#split-ranges button').nth(0).click();
    await page.locator('#split-sound').selectOption('demo-loop-bass.wav.json');
    await page.locator('#split-ranges button').nth(1).click();
    const splitCanvas=await page.locator('#split-wave').boundingBox();
    await page.mouse.move(splitCanvas.x+1,splitCanvas.y+2);
    await page.mouse.down();
    await page.mouse.move(splitCanvas.x+splitCanvas.width-1,splitCanvas.y+splitCanvas.height-2);
    await page.mouse.up();
    const releaseField=page.getByLabel('release',{exact:true});
    const setRangeRelease=async value=>{
      await tab('adsr');
      await releaseField.fill(String(value));
      await releaseField.press('Tab');
    };
    await setRangeRelease(7);
    assert.match(await page.locator('#split-env-target').textContent(),/PSG Wave/);
    assert.equal(await releaseField.getAttribute('max'),'7');
    await tab('group');
    await page.locator('#split-ranges button').nth(0).click();
    await setRangeRelease(0);
    assert.match(await page.locator('#split-env-target').textContent(),/demo-loop-bass.wav.json/);
    assert.equal(await releaseField.getAttribute('max'),'255');
    await tab('group');
    const editReport=await page.evaluate(()=>window.voiceReports);
    await page.waitForFunction(n=>window.voiceReports>=n+4,editReport);
    assert.ok(await page.evaluate(()=>window.soundingWave?.[15]===15 && window.pcmVoices.some(([wav,key])=>wav==='demo-bass.wav' && key===61)));
    await page.keyboard.up('w');
    await page.keyboard.up('s');
    await page.waitForFunction(()=>!window.soundingWave);
    await page.keyboard.down('w');
    await page.keyboard.down('s');
    await page.waitForFunction(()=>window.soundingWave?.[0]===15 && window.soundingWave[31]===0 && window.pcmVoices.some(([wav,key])=>wav==='demo-loop-bass.wav' && key===61));
    await page.keyboard.up('w');
    await page.keyboard.up('s');
    await page.getByLabel('Menu',{exact:true}).click();
    const splitDownload=page.waitForEvent('download');
    await page.locator('#export-cassette').click();
    const splitZip=await fs.readFile(await (await splitDownload).path());
    await page.locator('#split-down').click();
    assert.equal(await page.locator('#split-note').textContent(),'C#4');
    await page.locator('#cassette-file').setInputFiles({name:'split.zip',mimeType:'application/zip',buffer:splitZip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    await tab('group');
    assert.equal(await page.locator('#split-note').textContent(),'D4');
    await tab('keyboard');
    await page.locator('#key-base').selectOption('60');
    await page.keyboard.down('w');
    await page.waitForFunction(()=>window.pcmVoices.some(([wav,key])=>wav==='demo-loop-bass.wav' && key===61));
    await page.keyboard.down('s');
    await page.waitForFunction(()=>window.soundingWave?.[0]===15 && window.soundingWave[31]===0);
    await page.keyboard.up('w');
    await page.keyboard.up('s');
    await page.waitForFunction(()=>window.waveStage==='release' && !window.pcm[0].slice(-224).some(Boolean));
    await page.waitForFunction(()=>!window.soundingWave);
    await tab('group');
    await page.locator('#split-ranges button').nth(1).click();
    const upperSound=page.locator('#split-sound');
    await upperSound.selectOption('demo-loop-bass.wav.json');
    const expectSplitNotes=upper=>page.waitForFunction(wav=>
      window.pcmVoices.some(([name,key])=>name==='demo-loop-bass.wav' && key===61) &&
      window.pcmVoices.some(([name,key])=>name===wav && key===62),upper);
    await tab('keyboard');
    await page.keyboard.down('w');
    await page.keyboard.down('s');
    await expectSplitNotes('demo-loop-bass.wav');
    await tab('group');
    await upperSound.selectOption('demo-bass.wav.json');
    const swapReport=await page.evaluate(()=>window.voiceReports);
    await page.waitForFunction(n=>window.voiceReports>=n+4,swapReport);
    await expectSplitNotes('demo-loop-bass.wav');
    await page.keyboard.up('s');
    await tab('keyboard');
    await page.keyboard.down('s');
    await expectSplitNotes('demo-bass.wav');
    await page.keyboard.up('s');
    await page.keyboard.up('w');
    await tab('adsr');
    assert.match(await page.locator('#split-env-target').textContent(),/PCM · .*demo-bass.wav.json/);
    assert.equal(await releaseField.getAttribute('max'),'255');
    await tab('group');
    await page.getByLabel('Menu',{exact:true}).click();
    const pcmDownload=page.waitForEvent('download');
    await page.locator('#export-cassette').click();
    const pcmZip=await fs.readFile(await (await pcmDownload).path());
    await upperSound.selectOption('wave');
    await page.locator('#cassette-file').setInputFiles({name:'pcm-split.zip',mimeType:'application/zip',buffer:pcmZip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    await tab('group');
    await page.locator('#split-ranges button').nth(1).click();
    assert.equal(await upperSound.inputValue(),'demo-bass.wav.json');
    assert.equal(await page.locator('#split-note').textContent(),'D4');
    await tab('keyboard');
    await page.keyboard.down('w');
    await page.keyboard.down('s');
    await expectSplitNotes('demo-bass.wav');
    await page.keyboard.up('s');
    await page.keyboard.up('w');
    await tab('group');
    await upperSound.selectOption('wave');
    await tab('adsr');
    assert.equal(await releaseField.inputValue(),'7');
    await tab('keyboard');
    await page.keyboard.down('s');
    await page.waitForFunction(()=>window.soundingWave?.[0]===15 && window.soundingWave[31]===0);
    await page.keyboard.up('s');
    console.log('PCM split retains held notes, WAV assignments, split point and alternate Wave across cassette restore.');
    await tab('group');
    const splitTrack=await page.locator('#track-name').textContent();
    const createFromGroup=async (name,sound,boundary=62)=>{
      await page.locator('#split-new').click();
      await page.locator('#kit-new-name').fill(name);
      await page.locator('#split-new-lower').selectOption('demo-loop-bass.wav.json');
      await page.locator('#split-new-upper').selectOption(sound);
      await page.locator('#split-new-note').selectOption(String(boundary));
      await page.locator('#kit-new-name').press('Enter');
      assert.ok(await page.locator('#kit-new-dialog').isHidden());
      assert.equal(await page.locator('#split-note').textContent(),boundary===60?'C4':'D4');
      assert.equal(await page.locator('#track-name').textContent(),splitTrack);
    };
    const playDirectSplit=async wave=>{
      await tab('keyboard');
      await page.keyboard.down('w');
      await page.keyboard.down('s');
      if (wave) await page.waitForFunction(()=>window.soundingWave?.[15]===15 &&
        window.pcmVoices.some(([wav,key])=>wav==='demo-loop-bass.wav' && key===61));
      else await expectSplitNotes('demo-bass.wav');
      await page.keyboard.up('s');
      await page.keyboard.up('w');
    };
    await createFromGroup('two WAVs','demo-bass.wav.json');
    await playDirectSplit(false);
    await page.getByLabel('Menu',{exact:true}).click();
    const directDownload=page.waitForEvent('download');
    await page.locator('#export-cassette').click();
    const directZip=await fs.readFile(await (await directDownload).path());
    await tab('group');
    await createFromGroup('bass and wave','wave');
    await playDirectSplit(true);
    await page.locator('#cassette-file').setInputFiles({name:'direct.zip',mimeType:'application/zip',buffer:directZip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    assert.equal(await page.locator('#files button[aria-pressed=true]').first().textContent(),'two WAVs.json');
    await playDirectSplit(false);
    console.log('Created PCM/PCM and PCM/Wave splits from Voice Group and replayed the restored cassette.');
    await tab('group');
    await createFromGroup('three registers','wave',60);
    const regions=page.locator('#split-ranges button');
    await regions.nth(1).click();
    await page.locator('#split-divide').click();
    await page.locator('#split-divide-note').selectOption('72');
    await page.getByRole('dialog').getByRole('button',{name:'Split',exact:true}).click();
    assert.equal(await regions.count(),3);
    assert.match(await regions.nth(1).textContent(),/C4–B4 · PSG Wave/);
    assert.match(await regions.nth(2).textContent(),/C5–.*PSG Wave/);
    await upperSound.selectOption('demo-bass.wav.json');
    await page.locator('#split-up').click();
    assert.match(await regions.nth(0).textContent(),/B3 · demo-loop-bass/);
    assert.match(await regions.nth(1).textContent(),/C4–C5/);
    await page.locator('#split-down').click();
    const playThree=async ()=>{
      await tab('keyboard');
      await page.locator('#key-base').selectOption('48');
      await page.keyboard.down('j');
      await page.waitForFunction(()=>window.pcmVoices.some(([wav,key])=>wav==='demo-loop-bass.wav' && key===59));
      await page.keyboard.up('j');
      await page.locator('#key-base').selectOption('60');
      for (const [key,note] of [['a',60],['j',71]]) {
        await page.keyboard.down(key);
        await page.waitForFunction(n=>window.waveKey===n,note);
        await page.keyboard.up(key);
      }
      await page.keyboard.down('k');
      await page.waitForFunction(()=>window.pcmVoices.some(([wav,key])=>wav==='demo-bass.wav' && key===72));
      await page.keyboard.up('k');
    };
    await playThree();
    await page.getByLabel('Menu',{exact:true}).click();
    const threeDownload=page.waitForEvent('download');
    await page.locator('#export-cassette').click();
    const threeZip=await fs.readFile(await (await threeDownload).path());
    await tab('group');
    await regions.nth(2).click();
    await upperSound.selectOption('wave');
    await page.locator('#cassette-file').setInputFiles({name:'three.zip',mimeType:'application/zip',buffer:threeZip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    assert.equal(await regions.count(),3);
    assert.equal(await page.locator('#track-name').textContent(),splitTrack);
    await playThree();
    console.log('Three restored ranges route B3, C4, B4 and C5 to PCM, Wave, Wave and PCM.');
    if (await page.locator('#files-pane').isHidden()) await page.locator('#files-toggle').click();
    await page.getByRole('button',{name:'demo-kick-noise-kit.json',exact:true}).click();
    await page.locator('#key-base').selectOption('60');
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.pcm[0].slice(-448).some(Boolean));
    await page.keyboard.up('a');
    for (const [key,nr43] of [['s',0x25],['d',0x14]]) {
      await page.keyboard.down(key);
      await page.waitForFunction(expected=>window.kitNoise===expected && window.squarePeak>0,nr43);
      await page.keyboard.up(key);
      await page.waitForFunction(()=>window.kitNoise===undefined);
    }
    await tab('group');
    await page.getByRole('button',{name:'D4 · Noise',exact:true}).click();
    await page.keyboard.down('s');
    await page.waitForFunction(()=>window.kitNoise===0x25);
    await page.locator('#kit-key-up').click();
    await page.locator('#kit-width-7').click();
    // A render quantum must elapse before checking the already sounding voice.
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.equal(await page.evaluate(()=>window.kitNoise),0x25);
    await page.keyboard.up('s');
    await page.keyboard.down('s');
    await page.waitForFunction(()=>window.kitNoise===0x2c);
    await page.keyboard.up('s');
    await page.getByRole('button',{name:'E4 · Noise',exact:true}).click();
    assert.equal(await page.locator('#kit-play-key').textContent(),'72 (C5)');
    assert.equal(await page.locator('#kit-width-15').getAttribute('aria-pressed'),'true');
    await page.getByRole('button',{name:'C4 · demo-kick.wav',exact:true}).click();
    assert.equal(await page.locator('#kit-wav').inputValue(),'demo-kick.wav.json');
    assert.ok(await page.locator('#kit-noise-field').isHidden());
    // Hold a looping sample so the voice survives the UI interactions.
    await page.locator('#kit-wav').selectOption('demo-loop-bass.wav.json');
    const expectPlaying=(wav,key)=>page.waitForFunction(([wav,key])=>
      window.pcmVoices.some(([sample,pitch])=>sample===wav && pitch===key),[wav,key]);
    await page.keyboard.down('a');
    await expectPlaying('demo-loop-bass.wav',60);
    await page.locator('#kit-key-up').click();
    await page.locator('#kit-wav').selectOption('demo-bass.wav.json');
    const reports=await page.evaluate(()=>window.voiceReports);
    await page.waitForFunction(n=>window.voiceReports>=n+4,reports);
    await expectPlaying('demo-loop-bass.wav',60);
    await page.keyboard.up('a');
    await page.keyboard.down('a');
    await expectPlaying('demo-bass.wav',61);
    await page.keyboard.up('a');
    async function addF4(sound) {
      await page.locator('#kit-add summary').click();
      assert.equal(await page.locator('#kit-free-key option[value="60"]').count(),0);
      await page.locator('#kit-free-key').selectOption('65');
      await page.locator('#kit-sound').selectOption(sound);
      await page.locator('#kit-add-confirm').click();
      assert.equal(await page.locator('#kit-delete').textContent(),'Delete F4');
      assert.equal(await page.locator('#kit-free-key option[value="65"]').count(),0);
    }
    await addF4('pcm');
    await page.locator('#kit-wav').selectOption('demo-metal-tick.wav.json');
    const tickKey=parseInt(await page.locator('#kit-play-key').textContent(),10);
    await page.keyboard.down('f');
    await expectPlaying('demo-metal-tick.wav',tickKey);
    await page.keyboard.up('f');
    await page.locator('#kit-delete').click();
    assert.equal(await page.locator('#kit-keys button[data-key="65"]').count(),0);
    await addF4('noise');
    await page.locator('#kit-width-7').click();
    await page.keyboard.down('f');
    await page.waitForFunction(()=>window.kitNoise===0x2d);
    await page.keyboard.up('f');
    await page.getByLabel('Menu',{exact:true}).click();
    const kitDownload=page.waitForEvent('download');
    await page.locator('#export-cassette').click();
    const kitZip=await fs.readFile(await (await kitDownload).path());
    await page.getByLabel('Menu',{exact:true}).click();
    await page.locator('#new-cassette').click();
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
    await page.locator('#cassette-file').setInputFiles({name:'kit.zip',mimeType:'application/zip',buffer:kitZip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    await tab('group');
    await page.getByRole('button',{name:'D4 · Noise',exact:true}).click();
    assert.equal(await page.locator('#kit-play-key').textContent(),'68 (G#4)');
    assert.equal(await page.locator('#kit-width-7').getAttribute('aria-pressed'),'true');
    await page.keyboard.down('s');
    await page.waitForFunction(()=>window.kitNoise===0x2c);
    await page.keyboard.up('s');
    await page.getByRole('button',{name:'C4 · demo-bass.wav',exact:true}).click();
    assert.equal(await page.locator('#kit-play-key').textContent(),'61 (C#4)');
    assert.equal(await page.locator('#kit-wav').inputValue(),'demo-bass.wav.json');
    await page.keyboard.down('a');
    await expectPlaying('demo-bass.wav',61);
    await page.keyboard.up('a');
    await page.getByRole('button',{name:'F4 · Noise',exact:true}).click();
    assert.equal(await page.locator('#kit-width-7').getAttribute('aria-pressed'),'true');
    await page.keyboard.down('f');
    await page.waitForFunction(()=>window.kitNoise===0x2d);
    await page.keyboard.up('f');
    console.log('Added PCM and Noise on F4, deleted the PCM assignment, and recalled the Noise from cassette.');
    await choose('CH8');
    await page.locator('#kit-new').click();
    await page.locator('#kit-new-name').fill('demo-kit.json');
    await page.locator('#kit-new-form button', {hasText:'Create'}).click();
    assert.ok(await page.locator('#kit-new-dialog').isVisible());
    assert.match(await page.locator('#kit-new-name').evaluate(e=>e.validationMessage),/already exists/);
    await page.locator('#kit-new-name').fill('Studio drums');
    await page.locator('#kit-new-name').press('Enter');
    assert.equal(await page.locator('#sample-name').textContent(),'Studio drums.json');
    assert.equal(await page.locator('#kit-free-key option').count(),128);
    assert.equal(await page.locator('#kit-keys button').count(),0);
    assert.equal(await page.locator('#kit-add').getAttribute('open'),'');
    await page.locator('#kit-free-key').selectOption('60');
    await page.locator('#kit-sound').selectOption('pcm');
    await page.locator('#kit-add-confirm').click();
    await page.locator('#kit-wav').selectOption('my-bell.wav.json');
    const bellPitch=parseInt(await page.locator('#kit-play-key').textContent(),10);
    await page.locator('#kit-add summary').click();
    await page.locator('#kit-free-key').selectOption('62');
    await page.locator('#kit-sound').selectOption('noise');
    await page.locator('#kit-add-confirm').click();
    await page.getByLabel('Menu',{exact:true}).click();
    const studioDownload=page.waitForEvent('download');
    await page.locator('#export-cassette').click();
    const studioZip=await fs.readFile(await (await studioDownload).path());
    await page.getByLabel('Menu',{exact:true}).click();
    await page.locator('#new-cassette').click();
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
    await page.locator('#cassette-file').setInputFiles({name:'studio.zip',mimeType:'application/zip',buffer:studioZip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    assert.equal(await page.locator('#track-name').textContent(),'CH8');
    assert.equal(await page.locator('#sample-name').textContent(),'Studio drums.json');
    await page.keyboard.down('a');
    await expectPlaying('my-bell.wav',bellPitch);
    await page.keyboard.up('a');
    await page.keyboard.down('s');
    await page.waitForFunction(()=>window.kitNoise===0x25);
    await page.keyboard.up('s');
    console.log('Created an empty kit on CH8, protected an existing name, and restored both drum sounds.');
    assert.deepEqual(errors,[]);
    console.log('Factory kick / Noise kit plays three keys with PCM and both mapped Noise pitches.');
    console.log('Custom PCM / Wave split plays B3 and C4 independently on one track.');
    console.log('CH5 chord, key-up after track change, scheduled CH7 AUTO follow and workspace tabs pass.');
    console.log('Loop bass example shows its WAV, both keys and release in each playback mode.');
    console.log('Copied preset JS plays the named WAV after the keyboard switches to Reed.');
  } finally {await browser.close();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
