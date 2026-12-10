// SPDX-License-Identifier: BSD-3-Clause
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const http=require('node:http');
const {chromium}=require('playwright');

async function main() {
  const stress=process.argv.includes('--monitor-load');
  const webRoot=process.env.MP2K_WEB_ROOT ?? path.join(__dirname,'../docs');
  const browser=await chromium.launch({args:['--mute-audio']});
  const server=http.createServer();
  try {
    const page=await browser.newPage();
    await page.route('https://cdnjs.cloudflare.com/**',route=>route.abort());
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const promptAnswers=[];
    page.on('dialog',d=>d.type()==='prompt' ? d.accept(promptAnswers.shift() ?? d.defaultValue()) : d.accept());
    server.on('request',async (req,res)=>{
      try {
        const pathname=new URL(req.url,'http://localhost').pathname;
        if (!(process.env.MP2K_WEB_ROOT && pathname==='/') && !['/synth-gba-mp2k/','/playground/','/synth/synth_','/synth-spu/file_context_menu.js','/js/','/generated/','/synth-dmg/','/vgm_analyzer/gsf/','/synth-nitro-ds/','/synth-scsp/'].some(prefix=>pathname.startsWith(prefix))) throw Error();
        const file=path.join(webRoot,pathname==='/'?'index.html':pathname);
        let body=await fs.readFile(file);
        if (!stress && file.endsWith('/worklet.mjs')) {
          // Tap the production render's two integer FIFOs before host resampling.
          body=body.toString().replace('let cursor = 0;',
            'this.port.postMessage({capture:[this.a.slice(0,count),this.b.slice(0,count)]}); let cursor = 0;').replace('if (currentFrame >= this.nextPosition)',
              'this.port.postMessage({track1:this.chip.trackControls[0],ch1Bend:this.chip.trackControls[0].bend,overlappingThird:this.chip.slots.some(v=>v?.releasing && v.playKey===60) && this.chip.slots.some(v=>v && !v.releasing && v.playKey===64),pcmVoices:this.chip.slots.filter(v=>v && !v.releasing).map(v=>[v.sample?.wav,v.playKey,v.sample?.adsr?.release,v.velocity,v.priority,v.channel.readSample.frequency,v.id]),squarePeak:this.psg.some(ch=>ch.state) ? Math.max(...apuLeft) : 0}); if (currentFrame >= this.nextPosition)');
        }
        if (process.argv.includes('--lfo-targets') && file.endsWith('/worklet.mjs')) {
          body=body.toString().replace('if (currentFrame >= this.nextPosition)', `
            const reed=this.chip.slots.find(v=>v?.track===0 && v.channel.envelope.stage==='sustain');
            if (reed) this.port.postMessage({reedLfo:[reed.id,reed.playKey,reed.channel.readSample.frequency,
              reed.channel.gains.left,reed.channel.gains.right]});
            if (currentFrame >= this.nextPosition)`);
        }
        res.setHeader('Content-Type',file.endsWith('.html')?'text/html':
          file.endsWith('.css')?'text/css':file.endsWith('.webp')?'image/webp':file.endsWith('.wasm')?'application/wasm':'application/javascript');
        res.end(body);
      } catch {res.writeHead(404).end();}
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    if (!stress) await page.addInitScript(()=>{
      window.pcm=[[],[]];
      window.AudioWorkletNode=class extends AudioWorkletNode {
        constructor(...args) {
          super(...args);
          const target=window.pcm;
          this.port.addEventListener('message',({data})=>{
            if (data.type==='squareState' && data.square<=2) {
              (window.squareChannels ??= {})[data.square]=data.state;
            }
            if (data.type==='squareState' && data.square===4) {
              window.kitNoise=data.state?.nr43;
              window.noiseStage=data.state?.stage;
            }
            if (data.type==='squareState' && data.square===3) {
              window.soundingWave=data.state?.points;
              window.waveStage=data.state?.stage;
              window.waveKey=data.state?.key;
            }
            if (data.reedLfo) (window.reedReports ??= []).push(data.reedLfo);
            if (data.overlappingThird) window.heardOverlap=true;
            if (data.pcmVoices) {window.track1=data.track1;window.ch1Bend=data.ch1Bend;window.pcmVoices=data.pcmVoices;window.voiceReports=(window.voiceReports ?? 0)+1;}
            if ('squarePeak' in data) window.squarePeak=data.squarePeak;
            if (data.type==='fifoWave') window.fifoPeak=Math.max(...data.pairs);
            if (data.capture) data.capture.forEach((samples,i)=>target[i].push(...samples));
          });
        }
      };
    });
    const devtools=stress && await page.context().newCDPSession(page);
    let contextId;
    if (stress) {
      await devtools.send('WebAudio.enable');
      devtools.on('WebAudio.contextCreated',({context})=>{contextId=context.contextId;});
      await page.addInitScript(()=>{
        window.monitorCounts={};
        window.updateCosts={};
        window.AudioWorkletNode=class extends AudioWorkletNode {
          constructor(...args) {
            super(...args);
            window.testAudio=args[0];
            this.addEventListener('processorerror',()=>window.processorFailed=true);
            this.port.addEventListener('message',({data})=>{
              if (data.type) window.monitorCounts[data.type]=(window.monitorCounts[data.type] ?? 0)+1;
            });
            const listen=this.port.addEventListener.bind(this.port);
            this.port.addEventListener=(type,callback,...options)=>listen(type,event=>{
              const kind=event.data?.type;
              if (!['fifoWave','lfoState','slotState','playhead'].includes(kind)) return callback(event);
              const start=performance.now();
              callback(event);
              (window.updateCosts[kind] ??= []).push(performance.now()-start);
            },...options);
          }
        };
      });
    }
    const entry=process.env.MP2K_WEB_ROOT ? '/' : '/synth-gba-mp2k/index.html';
    await page.goto('http://127.0.0.1:'+server.address().port+entry);
    if (process.env.MP2K_WEB_ROOT) {
      await page.waitForURL('**/synth-gba-mp2k/index.html');
      await page.locator('#piano').click();
      await page.keyboard.down('a');
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[1]===60) && window.pcm.some(side=>side.some(Boolean)));
      await page.keyboard.up('a');
      // Return to factory keyboard defaults for the rest of the suite.
      await page.reload();
    }
    const tab=async name=>{
      if (['pcm','psg','adsr','mapping','controls','lfo','group'].includes(name)) {
        await page.locator('#top-tabs [data-panel=mp2k]').click();
        const section=name==='group' ? 'group' : 'track';
        await page.locator('#mp2k-tabs [data-panel='+section+']').click();
        if (section!=='group') await page.locator('#mp2k-detail-tabs [data-panel='+name+']').click();
      } else if (['direct','dmgapu'].includes(name)) {
        await page.locator('#top-tabs [data-panel=soundchip]').click();
        await page.locator('#chip-tabs [data-panel='+name+']').click();
      } else await page.locator('button[data-panel='+name+']:visible').click();
    };
    if (process.argv.includes('--sequencer-mode')) {
      await page.click('#sequencer-mode');
      async function height() {
        const editor=page.locator('#command-source:visible,#command-monaco:visible');
        const box=await editor.boundingBox();
        assert.ok(box && box.height>120);
        assert.ok(Math.abs(await page.locator('#body-pane').evaluate(n=>n.getBoundingClientRect().bottom)-box.y-box.height)<64);
        return box.height;
      }
      await page.setViewportSize({width:950,height:650});
      const short=await height();
      await page.setViewportSize({width:950,height:900});
      assert.ok(await height()>short+220);
      await page.click('#code-mode');assert.ok(await page.locator('#code-panel').isVisible());
      await page.click('#synth-mode');
      await page.locator('#song-files button').first().evaluate(b=>b.click());
      assert.equal(await page.locator('#sequencer-mode').getAttribute('aria-pressed'),'true');
      await height();assert.deepEqual(errors,[]);
      console.log('Sequencer mode, editor resize and Files navigation passed.');return;
    }
    if (process.argv.includes('--auto-psg')) {
      await tab('pcm');await page.locator('#piano').click();
      await tab('psg');
      for (const [index,id] of ['assign-square','assign-square2','assign-wave','assign-noise'].entries()) {
        if (index) await page.click('#'+id);
        await page.keyboard.down('a');
        await page.waitForFunction(i=>window.squarePeak>0 && !window.pcmVoices.length &&
          (i<2 ? window.squareChannels?.[i+1]?.key===60 : i===2 ? window.waveKey===60 : !!window.noiseStage),index);
        await page.keyboard.up('a');
        await page.waitForFunction(()=>window.squarePeak===0);
      }
      await tab('pcm');await page.keyboard.down('a');
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[0]==='0.voice.dat@0'));
      await page.keyboard.up('a');assert.deepEqual(errors,[]);
      console.log('AUTO keyboard sounds all four PSG voices and returns to V0 on PCM.');return;
    }
    if (process.argv.includes('--auto-voice')) {
      await tab('pcm');await page.locator('#piano').click();
      await page.locator('#tracks').getByText('CH1',{exact:true}).click();
      const voice=page.locator('#track-voice');
      await voice.selectOption('128');
      await page.locator('#tracks').getByText('CH2',{exact:true}).click();
      await voice.selectOption('128');
      await voice.selectOption('3');
      const source=page.getByRole('group',{name:'Edit and audition sound source'});
      assert.equal(await source.getByText('PSG',{exact:true}).getAttribute('aria-pressed'),'true');
      await page.keyboard.down('a');await page.waitForFunction(()=>window.waveKey===60);await page.keyboard.up('a');
      await page.locator('#tracks').getByText('CH1',{exact:true}).click();
      assert.equal(await voice.inputValue(),'128');
      assert.equal(await source.getByText('PCM',{exact:true}).getAttribute('aria-pressed'),'true');
      await page.locator('#tracks').getByText('AUTO',{exact:true}).click();
      await tab('pcm');
      assert.ok(await voice.isHidden());
      const hear=wav=>page.waitForFunction(w=>window.pcmVoices?.some(v=>v[0]===w),wav);
      await page.keyboard.down('a');await hear('0.voice.dat@0');await page.keyboard.up('a');
      await page.getByRole('button',{name:'0.voice.json',exact:true}).click();
      await page.locator('#voice-preset').selectOption('demo-bell.wav');
      await tab('pcm');
      await page.keyboard.down('s');await hear('0.voice.dat@0');await page.keyboard.up('s');
      await page.locator('#tracks').getByText('CH1',{exact:true}).click();
      await page.keyboard.down('a');await hear('128.voice.dat@0');await page.keyboard.up('a');
      assert.deepEqual(errors,[]);console.log('AUTO auditions V0 and preserves CH1 V128.');return;
    }
    if (process.argv.includes('--pane-scroll')) {
      await page.waitForFunction(()=>!document.querySelector('#import').disabled);
      for (const width of [1280,390]) {
        await page.setViewportSize({width,height:640});
        await page.locator('#synth-mode').click();
        await tab('pcm');
        const filesPane=page.locator('#files-pane'),bodyPane=page.locator('#body-pane');
        await filesPane.locator('details').evaluateAll(nodes=>nodes.forEach(node=>node.open=true));
        const top=pane=>pane.evaluate(node=>node.scrollTop);
        for (const pane of [bodyPane,filesPane]) await pane.evaluate(node=>node.scrollTop=0);
        for (const [target,other] of [[filesPane,bodyPane],[bodyPane,filesPane]]) {
          const before=await top(other),box=await target.boundingBox();
          await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
          await page.mouse.wheel(0,220);
          await page.waitForFunction(id=>document.getElementById(id).scrollTop>0,await target.getAttribute('id'),{timeout:4000});
          assert.equal(await top(other),before);
          assert.equal(await page.evaluate(()=>window.scrollY),0);
        }
        await page.locator('#files-toggle').click();
        assert.ok(await filesPane.isHidden());
        assert.ok((await bodyPane.boundingBox()).width>width*0.9);
        await page.locator('#files-toggle').click();
        await page.locator('#code-mode').click();
        assert.ok(await page.locator('#code-panel').isVisible());
        assert.ok(await page.evaluate(()=>document.scrollingElement.scrollHeight<=innerHeight+1));
      }
      assert.deepEqual(errors,[]);
      console.log('Independent Files and Synth scrolling passed at desktop and mobile widths.');return;
    }
    if (process.argv.includes('--mixer-levels')) {
      await page.addInitScript(()=>{
        const connect=AudioWorkletNode.prototype.connect;
        window.busMeters=[];
        AudioWorkletNode.prototype.connect=function(target,output,...rest) {
          if (target instanceof GainNode) {
            const meter=target.context.createAnalyser();
            target.connect(meter);
            window.busMeters[output]=meter;
          }
          return connect.call(this,target,output,...rest);
        };
      });
      await page.reload();await tab('mixer');
      assert.equal(await page.locator('#mix-value').textContent(),'100%');
      assert.equal(await page.locator('#apu-value').textContent(),'15%');
      await page.locator('#piano').click();
      const measure=async(panel,bus)=>{
        await tab(panel);await page.keyboard.down('a');
        await page.waitForFunction(i=>{
          const meter=window.busMeters[i];
          if (!meter) return false;
          const samples=new Float32Array(meter.fftSize);
          meter.getFloatTimeDomainData(samples);return samples.some(v=>v!==0);
        },bus);
        const rms=await page.evaluate(async i=>{
          const meter=window.busMeters[i],samples=new Float32Array(meter.fftSize);
          let power=0;
          for (let n=0;n<12;n++) {
            await new Promise(resolve=>setTimeout(resolve,25));
            meter.getFloatTimeDomainData(samples);
            power+=samples.reduce((sum,x)=>sum+x*x,0)/samples.length;
          }
          return Math.sqrt(power/12);
        },bus);
        await page.keyboard.up('a');return rms;
      };
      const pcm=await measure('pcm',0),apu=await measure('psg',1);
      await tab('mixer');await page.locator('#apu-volume').fill('100');
      const unity=await measure('psg',1);
      assert.ok(pcm>0 && unity>0 && apu/unity>0.13 && apu/unity<0.17);
      assert.deepEqual(errors,[]);console.log({pcm,apu,apuAt100:unity});return;
    }
    if (process.argv.includes('--sequence-voice-usage')) {
      await tab('pcm');
      await page.locator('#piano').click();
      await page.locator('#tracks').getByText('CH2',{exact:true}).click();
      await page.locator('#track-voice').selectOption('128');
      await tab('sequencer');
      await page.locator('#command-source').fill([
        'BPM 80','TRACK 1','VOICE 0','TIE Cn3, v096','W96','W96','EOT Cn3','FINE',
        'TRACK 2','VOICE 0','N48 En3, v096','W96','VOICE 3','TIE Gn3, v096','W96','EOT Gn3','FINE'
      ].join('\n'));
      await page.click('#score-play');
      await tab('group');
      const pick=n=>page.locator('#voice-definitions').getByText('V'+n,{exact:true}).click();
      await pick(0);
      const usage=(suffix)=>page.waitForFunction(s=>document.querySelector('#voice-track-usage').textContent.endsWith(s),suffix);
      await usage('Sequencer: CH1, CH2');
      await page.waitForFunction(()=>[60,64].every(key=>window.pcmVoices.some(v=>v[1]===key)));
      await usage('Sequencer: CH1');
      await pick(3);await usage('Sequencer: CH2');
      await page.waitForFunction(()=>window.waveKey===67 && window.pcmVoices.some(v=>v[1]===60));
      await tab('sequencer');await page.click('#score-stop');
      await tab('group');await pick(128);await usage('Used by CH2');
      await tab('pcm');
      assert.equal(await page.locator('#track-voice').inputValue(),'128');
      await page.keyboard.down('a');
      await page.waitForFunction(()=>window.pcmVoices.some(v=>v[0]==='128.voice.dat@0' && v[1]===60));
      await page.keyboard.up('a');
      assert.deepEqual(errors,[]);console.log('Shared PCM, CH2 Wave switch and post-stop keyboard passed.');return;
    }
    if (process.argv.includes('--copy-track-voice')) {
      await tab('pcm');
      const ch=n=>page.locator('#tracks').getByText('CH'+n,{exact:true}).click();
      const voice=page.locator('#track-voice');
      await ch(1);await voice.selectOption('128');
      await ch(2);await voice.selectOption('3');
      await tab('group');
      await page.locator('#voice-definitions').getByText('V128',{exact:true}).click();
      const usage=page.locator('#voice-track-usage');
      assert.equal(await usage.textContent(),'Used by CH1');
      await page.evaluate(async()=>{(await useSoundChip('mp2k')).setProgram(CH4,1,0);});
      assert.equal(await usage.textContent(),'Used by CH1, CH4');
      await page.evaluate(async()=>{(await useSoundChip('mp2k')).setPreset(CH4,null);});
      assert.equal(await usage.textContent(),'Used by CH1');
      await page.locator('#voice-definitions').getByText('V896',{exact:true}).click();
      assert.equal(await usage.textContent(),'No tracks assigned');
      await page.locator('#voice-definitions').getByText('V128',{exact:true}).click();
      await page.getByRole('button',{name:'Copy CH2 to V128',exact:true}).click();
      assert.equal(await page.locator('#voice-source').textContent(),'Wave');
      await tab('controls');
      assert.equal(await voice.inputValue(),'3');
      await ch(1);assert.equal(await voice.inputValue(),'128');
      await page.locator('#piano').click();await page.keyboard.down('a');
      await page.waitForFunction(()=>window.waveKey===60);await page.keyboard.up('a');
      await page.reload();await tab('group');
      await page.locator('#voice-definitions').getByText('V128',{exact:true}).click();
      assert.equal(await page.locator('#voice-source').textContent(),'Wave');
      assert.deepEqual(errors,[]);console.log('Copied CH2 to V128, preserved assignments and restored Wave.');return;
    }
    if (process.argv.includes('--voice-files')) {
      await page.waitForFunction(()=>!document.querySelector('#import').disabled);
      const fileRows=await page.locator('#voice-files button').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top));
      assert.ok(fileRows.length>1 && fileRows.every((y,i)=>!i || y>fileRows[i-1]));
      const waveFile=page.getByRole('button',{name:'3.voice.json',exact:true});
      await waveFile.click();
      const editor=page.locator('#voice-editor'), wave=editor.locator('canvas');
      await editor.getByRole('button',{name:'Triangle'}).click();
      await wave.focus();await wave.press('ArrowRight');await wave.press('ArrowUp');
      assert.match(await editor.locator('output').textContent(),/Point 2\/32 · 2\/15/);
      const box=await wave.boundingBox();
      await page.mouse.move(box.x+1,box.y+2);await page.mouse.down();
      await page.mouse.move(box.x+box.width-1,box.y+box.height-2,{steps:5});await page.mouse.up();
      await page.reload();await waveFile.click();
      assert.match(await editor.locator('output').textContent(),/Point 1\/32 · 15\/15/);
      await page.click('#new-voice');
      await page.locator('#add-voice-number').fill('9999');
      await page.getByRole('button',{name:'Add voice',exact:true}).click();
      await page.locator('#voice-preset').selectOption('demo-bell.wav');
      const root=page.locator('#voice-editor').getByLabel('Root key');
      await root.fill('72');await root.dispatchEvent('change');
      assert.equal(await page.locator('dialog[open]').count(),0);
      const voice=page.getByRole('button',{name:'9999.voice.json',exact:true});
      await voice.waitFor();
      await page.reload();
      await voice.click();
      assert.equal(await root.inputValue(),'72');
      assert.equal(await page.locator('#voice-definitions [aria-pressed=true]').textContent(),'V9999');
      await tab('controls');
      await page.locator('#tracks').getByText('CH1',{exact:true}).click();
      await page.locator('#track-voice').selectOption('9999');
      await page.evaluate(async()=>{const chip=await useSoundChip('mp2k');chip.noteOn(CH1,60);});
      await page.waitForFunction(()=>window.pcmVoices.some(v=>v[0]==='9999.voice.dat@0'));
      await page.getByLabel('Menu',{exact:true}).click();
      const saving=page.waitForEvent('download');
      await page.click('#export-cassette');
      const zip=await fs.readFile(await (await saving).path());
      const doc=await page.evaluate(async bytes=>{
        const {loadPlaygroundCassette}=await import('../playground/playground_cassette.js');
        const ar=await loadPlaygroundCassette(Uint8Array.from(bytes));
        if (!ar.files.get('voices/9999.voice.dat')?.length) throw Error('Missing PCM payload');
        return JSON.parse(new TextDecoder().decode(ar.files.get('voices/9999.voice.json')));
      },[...zip]);
      assert.equal(doc.sound.pcm.file,'9999.voice.dat');assert.equal(doc.sound.rootKey,72);assert.ok(!doc.preset);
      const editedLibrary=await page.evaluate(async bytes=>{
        const {loadPlaygroundCassette,createPlaygroundCassetteZip}=await import('../playground/playground_cassette.js');
        const {metadata,files}=await loadPlaygroundCassette(Uint8Array.from(bytes));
        const path='presets/demo-bell.wav.json';
        const preset=JSON.parse(new TextDecoder().decode(files.get(path)));
        preset.rootKey=41;
        files.set(path,new TextEncoder().encode(JSON.stringify(preset)));
        const entries=[...files].filter(([key])=>key!=='metadata.json').map(([path,data])=>({path,type:'binary',data}));
        return [...createPlaygroundCassetteZip(entries,{metadata})];
      },[...zip]);
      await page.locator('#cassette-file').setInputFiles({name:'voices.zip',mimeType:'application/zip',buffer:Buffer.from(editedLibrary)});
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
      await voice.click();
      assert.equal(await root.inputValue(),'72');
      assert.deepEqual(errors,[]);
      console.log('Voice 9999: independent PCM copy, reload, audition, ZIP and import passed');return;
    }
    if (process.argv.includes('--psg-adsr')) {
      const pressedSource=page.locator('.audition-source button[aria-pressed=true]');

      await page.locator('#piano').click();
      await tab('psg');
      await tab('adsr');
      assert.equal(await pressedSource.textContent(),'PSG');
      assert.ok(await page.locator('#square-envelope').isVisible());
      await page.keyboard.down('a');
      await page.waitForFunction(()=>window.squarePeak>0 && window.pcmVoices.length===0);
      await page.locator('#sq-sustain').fill('0');
      await page.waitForFunction(()=>window.squarePeak===0 && window.pcmVoices.length===0);
      await page.keyboard.up('a');
      await tab('psg');
      await page.click('#assign-square2');
      await tab('adsr');
      await page.locator('#sq-sustain').fill('8');
      await page.keyboard.down('s');
      await page.waitForFunction(()=>window.squareChannels?.[2] && window.squarePeak>0 && !window.pcmVoices.length);
      await page.keyboard.up('s');
      assert.deepEqual(errors,[]);
      await tab('pcm');
      await tab('adsr');
      assert.equal(await pressedSource.textContent(),'PCM');
      assert.ok(await page.locator('#adsr').isVisible());
      await page.keyboard.down('a');
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[1]===60) && window.squarePeak===0);
      await page.getByRole('button',{name:'Decrease sustain'}).click();
      const sustain=Number(await page.getByLabel('sustain',{exact:true}).inputValue());
      await page.waitForFunction(level=>document.querySelector('#envelope-meter').value===level,sustain);
      await page.keyboard.up('a');
      await tab('psg');
      await tab('adsr');
      assert.equal(await pressedSource.textContent(),'PSG');
      assert.ok(await page.locator('#square-envelope').isVisible());
      assert.equal(await page.locator('#sq-sustain').inputValue(),'8');
      assert.deepEqual(errors,[]);
      await page.evaluate(async()=>{
        const chip=await useSoundChip('mp2k');
        chip.setProgram(CH2,0,2);
      });
      await page.locator('#tracks').getByRole('button',{name:'CH2',exact:true}).click();
      assert.equal(await page.locator('#sq-sustain').inputValue(),'8');
      await page.locator('#sq-sustain').fill('6');
      await page.locator('#tracks').getByRole('button',{name:'CH1',exact:true}).click();
      assert.equal(await page.locator('#sq-sustain').inputValue(),'6');
      await page.evaluate(async()=>{(await useSoundChip('mp2k')).setProgram(CH3,0,2);});
      await page.locator('#tracks').getByRole('button',{name:'CH3',exact:true}).click();
      assert.equal(await page.locator('#sq-sustain').inputValue(),'6');
      assert.deepEqual(errors,[]);
      await tab('group');
      const rows=page.locator('#voice-definitions button');
      assert.equal(await rows.first().textContent(),'V0');
      assert.equal(await rows.count(),7);
      assert.ok(await page.locator('#tracks').isHidden());
      assert.ok(await page.locator('#track-voice').isHidden());
      await tab('controls');
      await page.locator('#track-voice').selectOption('2');
      await tab('psg');
      assert.ok(await page.locator('#psg-panel').isVisible());
      await tab('controls');
      assert.ok(await page.locator('#track-volume').isVisible());
      assert.ok(await page.locator('#square-envelope').isHidden());
      await tab('lfo');
      assert.equal(await page.locator('#lfo-heading').textContent(),'Track 3 · LFO');
      await page.locator('#code-mode').click();
      await tab('adsr');
      assert.equal(await pressedSource.textContent(),'PSG');
      assert.ok(await page.locator('#square-envelope').isVisible());
      assert.ok(await page.locator('#track-volume').isHidden());
      await page.locator('#track-voice').selectOption('128');
      assert.equal(await pressedSource.textContent(),'PCM');
      await page.locator('#track-voice').selectOption('3');
      assert.equal(await pressedSource.textContent(),'PSG');
      assert.ok(await page.locator('#square-envelope').isVisible());
      await page.keyboard.down('a');
      await page.waitForFunction(()=>window.waveKey===60 && window.pcmVoices.length===0);
      await page.keyboard.up('a');
      assert.deepEqual(errors,[]);
      console.log('Voice, Voice Group and Track navigation, PCM/PSG audition and shared edits passed');
      return;
    }
    if (process.argv.includes('--basic-sequencer')) {
      await tab('sequencer');
      const select=page.locator('#score-select'),text=page.locator('#command-source');
      await select.selectOption('bass-and-hit.json');
      const source=await text.inputValue();
      assert.match(source,/AT 0 NOTE C2/);
      assert.equal(await page.getByRole('button',{name:'Trigger',exact:true}).count(),0);
      const edit=';; bass test\n'+source.replace('AT 0 NOTE C2','AT 0 NOTE C#2');
      await text.fill(edit);
      await page.click('#score-play');
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[1]===37));
      await page.click('#score-stop');
      await select.selectOption('bank-switch-groove.json');
      assert.match(await text.inputValue(),/PATTERN[\s\S]+ORDER/);
      await select.selectOption('bass-and-hit.json');
      assert.equal(await text.inputValue(),edit);
      await page.click('#score-play');
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[1]===37) && window.pcm.some(side=>side.some(Boolean)));
      await page.click('#score-stop');
      assert.deepEqual(errors,[]);
      console.log('Sequence text edited, reopened and played through the PCM worklet.');
      return;
    }
    if (process.argv.includes('--file-menu')) {
      const row=path=>page.locator('[data-file-path="'+path+'"]');
      const act=async(path,label)=>{
        await row(path).click({button:'right'});
        await page.getByRole('menuitem',{name:label,exact:true}).click();
      };
      await page.waitForFunction(()=>!document.getElementById('export-cassette').disabled);
      await row('/examples').click();
      await act('/examples','New folder…');
      await act('/examples/untitled','New JavaScript file…');
      const js='/examples/untitled/untitled.js';
      await act(js,'Duplicate');
      await act('/examples/untitled/untitled-copy.js','Delete');
      promptAnswers.push('voice.js');
      await act(js,'Rename…');
      await act('/files/demo-bass.wav','Duplicate');
      promptAnswers.push('my-bass.wav');
      await act('/files/demo-bass-copy.wav','Rename…');
      await row('/presets/my-bass.wav.json').waitFor();
      await act('/files/my-bass.wav','Delete');
      assert.equal(await row('/presets/my-bass.wav.json').count(),0);
      await act('/presets','New instrument…');
      await act('/songs/held-duet.json','Duplicate');
      await page.reload();
      await row('/examples').click();
      await row('/examples/untitled/voice.js').waitFor();
      await row('/presets/untitled.json').waitFor();
      await row('/songs/held-duet-copy.json').waitFor();
      await page.getByLabel('Menu',{exact:true}).click();
      const saving=page.waitForEvent('download');
      await page.click('#export-cassette');
      const buffer=await fs.readFile(await (await saving).path());
      await page.locator('#cassette-file').setInputFiles({name:'project.zip',mimeType:'application/zip',buffer});
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
      await row('/examples/untitled/voice.js').waitFor();
      assert.equal(await row('/examples/untitled/untitled-copy.js').count(),0);
      assert.deepEqual(errors,[]);
      console.log('File menu creation, duplication, deletion, reload and cassette round trip passed.');
      return;
    }
    if (process.argv.includes('--reed-files')) {
      await tab('pcm');
      await page.getByRole('button',{name:'reed.json',exact:true}).click();
      const folders=await page.locator('#files-pane .file-folder summary').allTextContents();
      assert.deepEqual(folders,['examples/','presets/','samples/','sequencer-songs/','voices/']);
      for (const id of ['preset-files','sample-files','example-files','song-files']) {
        const names=await page.locator('#'+id+' button').allTextContents();
        assert.deepEqual(names,[...names].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})));
      }
      const download=page.waitForEvent('download');
      const row=page.getByRole('button',{name:'reed.json',exact:true});
      await row.click({button:'right'});
      await page.getByRole('menuitem',{name:'Download',exact:true}).click();
      const file=await download;
      assert.equal(file.suggestedFilename(),'reed.json');
      const preset=JSON.parse(await fs.readFile(await file.path(),'utf8'));
      preset.rootKey=57;
      await page.locator('#import').setInputFiles({name:'reed.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(preset))});
      await page.waitForFunction(()=>document.querySelector('#root').value==='57');
      await page.evaluate(async()=>{
        const chip=await useSoundChip('mp2k');
        chip.setPreset(CH1,'/presets/reed.json');
        chip.noteOn(CH1,'C4');
      });
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[1]===60) && window.pcm.every(side=>side.some(Boolean)));
      await page.getByLabel('Menu',{exact:true}).click();
      const saving=page.waitForEvent('download');
      await page.click('#export-cassette');
      const archive=await fs.readFile(await (await saving).path());
      const legacy=await page.evaluate(async bytes=>{
        const {loadPlaygroundCassette,createPlaygroundCassetteZip}=await import('../playground/playground_cassette.js');
        const {metadata,files}=await loadPlaygroundCassette(Uint8Array.from(bytes));
        if (JSON.parse(new TextDecoder().decode(files.get('presets/reed.json'))).rootKey!==57) throw Error('Missing Reed edits');
        if (!files.has('examples/bass.js')) throw Error('Missing example');
        const entries=[...files].filter(([path])=>!['metadata.json','presets/reed.json'].includes(path))
          .map(([path,data])=>({path:path==='examples/bass.js'?'code/bass.js':path,type:'binary',data}));
        return [...createPlaygroundCassetteZip(entries,{metadata})];
      },[...archive]);
      for (const buffer of [Buffer.from(legacy),archive]) {
        await page.locator('#cassette-file').setInputFiles({name:'reed.zip',mimeType:'application/zip',buffer});
        await page.waitForFunction(()=>!document.querySelector('main').inert && document.querySelector('#file-status').textContent==='Cassette imported.');
        await page.getByRole('button',{name:'reed.json',exact:true}).click();
        assert.equal(await page.locator('#root').inputValue(),'57');
      }
      const song=page.locator('[data-file-path="/songs/held-duet.json"]');
      await song.click({button:'right'});
      await page.getByRole('menuitem',{name:'Open in Sequencer'}).click();
      assert.ok(await page.locator('#sequencer-panel').isVisible());
      assert.equal(await page.locator('#score-select option:checked').textContent(),'/songs/held-duet.json');
      assert.deepEqual(errors,[]);
      console.log('Sorted Files and Reed JSON export, import and Code playback passed.');
      return;
    }
    if (process.argv.includes('--sequencer-code-restart')) {
      for (const action of ['stop','pause','pause-stop']) {
        await tab('sequencer');
        await page.click('#score-play');
        await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[0]===''));
        if (action.includes('pause')) {
          await page.click('#score-pause');
          await page.waitForFunction(()=>document.querySelector('#score-pause').textContent==='Resume');
        }
        if (action.includes('stop')) await page.click('#score-stop');
        await tab('code');
        await page.evaluate(()=>window.pcm.forEach(side=>side.length=0));
        await page.click('#run');
        await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[0]==='demo-bass.wav') &&
          window.pcm.every(side=>side.slice(-2048).some(Boolean)),null,{timeout:5000}).catch(error=>{
          throw Error('No Code audio after Sequencer '+action,{cause:error});
        });
        assert.equal(await page.locator('#score-position').textContent(),'Idle');
        await page.click('#stop');
      }
      assert.deepEqual(errors,[]);
      console.log('Code Run produced bass on both FIFOs after Stop, Pause and Pause → Stop.');
      return;
    }
    if (process.argv.includes('--command-monaco')) {
      // Point MP2K_MONACO_MIN at monaco-editor@0.52.2/min to test offline.
      await page.route('https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.52.2/min/**',route=>{
        const file=new URL(route.request().url()).pathname.split('/min/')[1].replace('loader.min.js','loader.js');
        return route.fulfill({path:path.join(process.env.MP2K_MONACO_MIN,file),headers:{'Access-Control-Allow-Origin':'*'}});
      });
      await page.click('#sequencer-mode');
      const view=page.locator('#command-monaco .monaco-editor');
      await view.waitFor();
      assert.ok((await view.boundingBox()).height>120);
      assert.ok(await page.locator('#command-source').isHidden());
      await page.locator('#song-files button').filter({hasText:'track-jump.json'}).click();
      await page.locator('#command-track').selectOption('1');
      await page.evaluate(()=>{
        const editor=monaco.editor.getEditors().find(e=>e.getModel()?.getLanguageId()==='mp2k-track');
        editor.setPosition(editor.getModel().getFullModelRange().getEndPosition());
        editor.focus();
      });
      await page.keyboard.press('Enter');await page.keyboard.type('GO');
      await page.keyboard.press('Control+Space');
      await view.locator('.suggest-widget.visible').getByText('GOTO',{exact:true}).first().waitFor();
      await page.keyboard.press('Escape');await page.keyboard.type('TO ');
      await page.keyboard.press('Control+Space');
      await view.locator('.suggest-widget.visible').getByText('riff',{exact:true}).first().waitFor();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Enter');
      for (const [typed,expected] of [['N12 ','Cn3'],[', ','v096'],[', ','gtp1']]) {
        await page.keyboard.type(typed);
        await page.keyboard.press('Control+Space');
        await view.locator('.suggest-widget.visible .monaco-list-row.focused').getByText(expected,{exact:true}).waitFor();
        await page.keyboard.press('Tab');
      }
      assert.match(await page.locator('#command-source').inputValue(),/N12 Cn3, v096, gtp1/);
      await page.keyboard.press('Enter');
      await page.keyboard.type('VOICE ');
      await page.keyboard.press('Control+Space');
      const choices=view.locator('.suggest-widget.visible');
      await choices.getByText('0 · Reed',{exact:true}).waitFor();
      assert.equal(await choices.getByText(/demo-bass/).count(),0);
      await choices.getByText('2 · Square 2',{exact:true}).dblclick();
      assert.match(await page.locator('#command-source').inputValue(),/VOICE 2$/);
      const draft=['  local: ;; draft label','goto local','PATT local','REPT 2, local # repeat'];
      await page.evaluate(lines=>{
        const editor=monaco.editor.getEditors().find(e=>e.getModel()?.getLanguageId()==='mp2k-track');
        editor.setValue(lines.join('\n'));
      },draft);
      for (const lineNumber of [2,3,4]) {
        await page.evaluate(({lineNumber,column})=>{
          const editor=monaco.editor.getEditors().find(e=>e.getModel()?.getLanguageId()==='mp2k-track');
          editor.setPosition({lineNumber,column});
          editor.focus();
        },{lineNumber,column:draft[lineNumber-1].indexOf('local')+2});
        await page.keyboard.press('F12');
        await page.waitForFunction(()=>{
          const editor=monaco.editor.getEditors().find(e=>e.getModel()?.getLanguageId()==='mp2k-track');
          return editor.getPosition().lineNumber===1 && editor.getPosition().column===3;
        });
      }
      await page.locator('#song-files button').filter({hasText:'pattern-calls.json'}).click();
      await page.locator('#command-track').selectOption('1');
      await page.click('#score-play');
      const at=label=>page.waitForFunction(label=>document.querySelector('#command-position').textContent===label,label);
      const offset=(await page.locator('#command-source').inputValue()).split('\n').indexOf('TRACK 2')+1;
      await at('Line '+(offset+3)+' → '+(offset+12));
      await page.waitForFunction(()=>{
        const model=monaco.editor.getModels().find(m=>m.getLanguageId()==='mp2k-track');
        const classes=model.getAllDecorations().map(d=>d.options.className);
        return classes.includes('command-current-line') && classes.includes('command-call-line');
      });
      await at('Line '+(offset+5));
      await at('Line '+(offset+6)+' → '+(offset+12));
      await at('Line '+(offset+8));
      await page.click('#score-pause');
      await page.waitForFunction(()=>document.querySelector('#score-pause').textContent==='Resume');
      assert.equal(await page.locator('#command-position').textContent(),'Line '+(offset+8));
      await page.click('#score-stop');
      await at('');
      await view.locator('.command-current-line').first().waitFor({state:'detached'});
      console.log('Monaco offered GOTO and the active track label.');
      return;
    }
    if (process.argv.includes('--command-tracks')) {
      await tab('sequencer');
      await page.waitForFunction(()=>document.querySelector('#score-select').value==='held-duet.json');
      assert.match(await page.locator('#command-source').inputValue(),/TIE Cn3/);
      await page.click('#score-play');
      const sounding=keys=>page.waitForFunction(keys=>keys.every(key=>window.pcmVoices?.some(v=>v[1]===key)),keys);
      await sounding([60,67]);
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[1]===60) && !window.pcmVoices.some(v=>v[1]===67));
      await page.click('#score-stop');
      await page.locator('#song-files button').filter({hasText:'track-jump.json'}).click();
      const track=page.locator('#command-track'),source=page.locator('#command-source');
      assert.match(await source.inputValue(),/FINE/);
      await track.selectOption('1');
      const original=await source.inputValue();
      await source.fill(original.replace('GOTO riff','GOTO missing'));
      await page.click('#score-play');
      assert.ok(await page.locator('#score-stop').isDisabled());
      assert.match(await page.locator('#command-status').textContent(),/Unknown label missing/);
      await track.selectOption('0');await track.selectOption('1');
      assert.match(await source.inputValue(),/GOTO missing/);
      await source.fill(original.replace('Gn2','An2'));
      await page.click('#score-play');
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[1]===57));
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[1]===67) && window.pcmVoices.some(v=>v[1]===48));
      await page.click('#score-stop');
      assert.deepEqual(errors,[]);
      console.log('Command track edits, label diagnostics and independent GOTO playback passed.');
      return;
    }
    if (process.argv.includes('--pcm-trio')) {
      await page.locator('#tracks').getByRole('button',{name:'CH1',exact:true}).click();
      const item=page.locator('#example-files [data-example=pcm-trio]');
      if (!await item.isVisible()) await item.locator('xpath=ancestor::details/summary').click();
      await item.click();
      await page.click('#run');
      const bars=[];
      for (const [depth,reverb] of [[0,0],[14,0],[14,64],[0,0]]) {
        await page.waitForFunction(({depth,reverb})=>{
          const voices=window.pcmVoices ?? [];
          return Number(document.querySelector('#lfo-depth').value)===depth &&
            Number(document.querySelector('#reverb-depth').value)===reverb &&
            voices.some(v=>v[1]===64) && voices.some(v=>v[0]==='demo-bass.wav' && v[1]===36) &&
            voices.some(v=>v[0]==='demo-kick.wav');
        },{depth,reverb},{timeout:12000}).catch(async error=>{
          console.error({depth,reverb},await page.evaluate(()=>[document.querySelector('#status').textContent,document.querySelector('#lfo-depth').value,document.querySelector('#reverb-depth').value,window.pcmVoices]));
          throw error;
        });
        bars.push(await page.evaluate(()=>window.pcm[0].length));
      }
      // All passes start on the same chord. Look beyond the final isolated
      // kick's 0.25 s source, away from the next pass and polling jitter.
      const tails=await page.evaluate(starts=>starts.slice(1).map(end=>
        window.pcm.some(side=>side.slice(end-8800,end-7200).some(Boolean))),bars);
      assert.deepEqual(tails,[false,false,true]);
      const code=page.locator('#code');
      await code.fill((await code.inputValue()).replace('"E4", "G4"', '"F4", "G4"'));
      await page.getByRole('button',{name:'Apply',exact:true}).click();
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[1]===65));
      await page.click('#stop');
      await page.waitForFunction(()=>window.pcmVoices?.length===0);
      assert.deepEqual(errors,[]);
      console.log('PCM trio played three passes, wet kick tail, repeat, edited melody and Stop.');
      return;
    }
    if (process.argv.includes('--lfo-targets')) {
      const item=page.locator('#example-files [data-example=lfo-targets]');
      if (!await item.isVisible()) await item.locator('xpath=ancestor::details/summary').click();
      await item.click();
      await page.click('#run');
      await page.waitForFunction(()=>new Set(window.reedReports?.map(r=>r[0])).size>=5,undefined,{timeout:15000});
      const notes=new Map();
      for (const [id,key,hz,left,right] of await page.evaluate(()=>window.reedReports)) {
        assert.equal(key,60);
        if (!notes.has(id)) notes.set(id,[]);
        notes.get(id).push([hz,left,right]);
      }
      const [plain,pitch,volume,pan,repeat]=notes.values();
      const [hz,left,right]=plain[0];
      assert.ok(left>0 && right>0);
      for (const frame of [...plain,...repeat]) assert.deepEqual(frame,plain[0]);
      assert.ok(pitch.every(([,l,r])=>l===left && r===right));
      assert.ok(pitch.some(([f])=>f<hz) && pitch.some(([f])=>f>hz));
      assert.ok([...volume,...pan].every(([f])=>f===hz));
      assert.ok(volume.every(([,l,r])=>Math.abs(l-r)<=3));
      assert.ok(volume.some(([,l,r])=>l<left && r<right) && volume.some(([,l,r])=>l>left && r>right));
      assert.ok(pan.every(([,l,r])=>Math.abs(l+r-left-right)<=3));
      assert.ok(pan.some(([,l,r])=>l<left && r>right) && pan.some(([,l,r])=>l>left && r<right));
      const code=page.locator('#code');
      await code.fill((await code.inputValue()).replace('const depth = 32;', 'const depth = 12;'));
      await page.getByRole('button',{name:'Apply',exact:true}).click();
      await page.waitForFunction(()=>document.querySelector('#lfo-depth').value==='12');
      await page.click('#stop');
      await page.waitForFunction(()=>window.pcmVoices?.length===0);
      assert.deepEqual(errors,[]);
      console.log('Reed LFO examples matched dry, pitch, volume and pan at sustain, repeated, applied and stopped.');
      return;
    }
    if (process.argv.includes('--index-loop')) {
      await page.locator('#root-script button').click();
      const code=page.locator('#code');
      const original=await code.inputValue();
      assert.match(original,/liveLoop\("bass"/);
      assert.equal(await page.locator('#example').inputValue(),'index');
      await page.click('#run');
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[1]===46));
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[1]===36));
      const edited=original.replace('["C2", "G2", "A#2", "G2"]','["A3"]');
      await code.fill(edited);
      await page.getByRole('button',{name:'Apply',exact:true}).click();
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[1]===57));
      await page.click('#stop');
      await page.waitForFunction(()=>!window.pcmVoices.length);
      await code.press('Control+s');
      await page.click('#project-menu summary');
      const downloading=page.waitForEvent('download');
      await page.click('#export-cassette');
      const zip=await fs.readFile(await (await downloading).path());
      await page.click('#project-menu summary');await page.click('#new-cassette');
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
      assert.equal(await code.inputValue(),original);
      await page.locator('#cassette-file').setInputFiles({name:'project.zip',mimeType:'application/zip',buffer:zip});
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
      assert.equal(await code.inputValue(),edited);
      assert.deepEqual(errors,[]);
      console.log('Factory index.js repeated, applied, stopped, reset and survived cassette export/import.');
      return;
    }
    if (process.argv.includes('--live-pan-volume')) {
      await tab('pcm');
      await page.locator('#tracks').getByRole('button',{name:'CH1',exact:true}).click();
      await page.locator('#synth-preset').selectOption('demo-loop-bass.wav');
      await tab('adsr');
      const release=page.getByRole('spinbutton',{name:'release',exact:true});
      await release.fill('254');
      await release.dispatchEvent('change');
      await usePiano();
      await tab('controls');
      const pan=page.locator('#track-pan'),volume=page.locator('#track-volume');
      const code=page.locator('#code');
      async function drag(input,fraction) {
        await input.scrollIntoViewIfNeeded();
        const {x,y,width,height}=await input.boundingBox();
        await page.mouse.move(x+width/2,y+height/2);
        await page.mouse.down();
        await page.mouse.move(x+1+(width-2)*fraction,y+height/2,{steps:5});
        await page.mouse.up();
      }
      // Require fresh FIFO A (right) and B (left) samples for every observation.
      async function peak(side,min,max=127) {
        const start=await page.evaluate(()=>window.pcm[0].length);
        const result=await page.waitForFunction(({side,min,max,start})=>{
          if (window.pcm[0].length < start+512) return false;
          const peaks=window.pcm.map(samples=>Math.max(...samples.slice(-256).map(Math.abs)));
          return peaks[side]>=min && peaks[side]<=max && peaks[1-side]<=1 && peaks;
        },{side,min,max,start},{timeout:4000}).catch(async error=>{
          const values=await page.evaluate(()=>({track:window.track1,voices:window.pcmVoices,peaks:window.pcm.map(samples=>Math.max(...samples.slice(-256).map(Math.abs)))}));
          throw Error('FIFO '+JSON.stringify({side,min,max,...values}),{cause:error});
        });
        return (await result.jsonValue())[side];
      }
      await page.evaluate(async()=>{(await useSoundChip('mp2k')).setReverb(0);});
      await drag(pan,0);
      await page.keyboard.down('a');
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[1]===60));
      const loud=await peak(1,10);
      await drag(pan,1);
      const right=await peak(0,10);
      await drag(volume,0.3);
      const quiet=await peak(0,2,Math.floor(right*0.6));
      await drag(volume,0);
      await peak(0,0,0);
      await tab('code');
      await code.fill('const chip=await useSoundChip("mp2k"); chip.setPan(CH1,0); chip.setVolume(CH1,127);');
      await page.locator('#run').click();
      await peak(1,10);
      assert.equal(await pan.inputValue(),'0');
      assert.equal(await volume.inputValue(),'127');
      await page.keyboard.up('a');
      await page.waitForFunction(()=>window.pcmVoices.length===0);
      await drag(pan,1);
      await peak(0,3);
      await code.fill('const chip=await useSoundChip("mp2k"); chip.setVolume(CH1,80); chip.setPan(CH1,0);');
      await page.locator('#run').click();
      await peak(1,2);
      assert.equal(await pan.locator('..').locator('output').textContent(),'0');
      assert.equal(await volume.locator('..').locator('output').textContent(),'80');
      assert.deepEqual(errors,[]);
      console.log('C4 keyboard hold and release: pointer and Code edits update track controls and live FIFO A/B.',
        {heldLeft:loud,heldRight:right,attenuatedRight:quiet});
      return;
    }
    if (process.argv.includes('--channel-presets')) {
      const setting=page.locator('#protect-presets'),picker=page.locator('#synth-preset'),root=page.locator('#root');
      await tab('setting');assert(await setting.isChecked());
      await tab('pcm');await picker.selectOption('demo-bell.wav');
      const before=await root.inputValue(),edited=String(Number(before)+1);
      await page.locator('#auto-apply').uncheck();
      await root.fill(edited);await root.dispatchEvent('change');
      assert.equal(await picker.inputValue(),'ch1.json');
      assert.deepEqual(await page.locator('#files-pane [data-dirty]').allTextContents(),['ch1.json']);
      await page.locator('#file-discard').click();assert.equal(await root.inputValue(),before);
      await root.fill(edited);await root.dispatchEvent('change');await page.locator('#file-save').click();
      await picker.selectOption('demo-bell.wav');assert.equal(await root.inputValue(),before);
      await picker.selectOption('ch1.json');assert.equal(await root.inputValue(),edited);
      await page.locator('#tracks').getByRole('button',{name:'CH2',exact:true}).click();
      await picker.selectOption('ch1.json');await root.fill('32');await root.dispatchEvent('change');
      assert.equal(await picker.inputValue(),'ch2.json');await page.locator('#auto-apply').check();
      await picker.selectOption('ch1.json');assert.equal(await root.inputValue(),edited);
      await tab('setting');await setting.uncheck();await page.reload();await tab('setting');assert(!await setting.isChecked());
      await tab('pcm');await picker.selectOption('demo-bell.wav');await root.fill('73');await root.dispatchEvent('change');
      assert.equal(await picker.inputValue(),'demo-bell.wav');
      await picker.selectOption('ch2.json');assert.equal(await root.inputValue(),'32');
      await tab('setting');await setting.check();await tab('pcm');
      await page.locator('#tracks').getByRole('button',{name:'CH2',exact:true}).click();
      await picker.selectOption('demo-split.json');
      await tab('adsr');
      const attack=page.getByRole('spinbutton',{name:'attack',exact:true});
      const initialAttack=await attack.inputValue(),nextAttack=String((Number(initialAttack)+1)%256);
      await attack.fill(nextAttack);await attack.dispatchEvent('change');
      assert.equal(await picker.inputValue(),'ch2.json');
      await picker.selectOption('demo-split.json');assert.equal(await attack.inputValue(),initialAttack);
      await picker.selectOption('ch2.json');assert.equal(await attack.inputValue(),nextAttack);
      await page.getByLabel('Menu',{exact:true}).click();
      const downloading=page.waitForEvent('download');
      await page.locator('#export-cassette').click();
      const zip=await fs.readFile(await (await downloading).path());
      await page.locator('#cassette-file').setInputFiles({name:'roundtrip.zip',mimeType:'application/zip',buffer:zip});
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
      await tab('adsr');await picker.selectOption('ch2.json');
      assert.equal(await attack.inputValue(),nextAttack);
      assert.deepEqual(errors,[]);console.log('Protected channel copies, Save/Discard, Auto apply and direct editing passed.');return;
    }
    // The remaining editor scenarios deliberately exercise shared preset editing.
    await tab('setting');await page.locator('#protect-presets').uncheck();await tab('pcm');
    if (process.argv.includes('--reference-tracks')) {
      // Monitor the final mixed bus, including imported songs, after Master.
      await page.evaluate(()=>{
        const start=AudioBufferSourceNode.prototype.start;
        window.scheduled=[];
        AudioBufferSourceNode.prototype.start=function(at,...rest){
          if (this.buffer) {
            window.scheduled.push([at,this.buffer.duration,at-this.context.currentTime]);
            const samples=this.buffer.getChannelData(0);
            let rises=0;
            for (let i=1;i<samples.length;i++) if (samples[i-1]<0 && samples[i]>=0) rises++;
            window.blockHz=rises/this.buffer.duration;
          }
          return start.call(this,at,...rest);
        };
        const create=AudioContext.prototype.createAnalyser;
        AudioContext.prototype.createAnalyser=function(){return window.referenceScope=create.call(this);};
      });
      const audible=()=>page.waitForFunction(()=>{
        if (!window.referenceScope) return false;
        const block=new Float32Array(2048);window.referenceScope.getFloatTimeDomainData(block);
        return block.some(v=>Math.abs(v)>.001);
      });
      const commands=[0xb3,22,128,0xb3,20,119,0xb3,21,17,0xb3,1,128,0xb3,2,240,0xb3,3,192,0xb3,4,135,0x61,255,255,0x66];
      const vgm=Buffer.alloc(256+commands.length);
      vgm.write('Vgm ');vgm.writeUInt32LE(vgm.length-4,4);vgm.writeUInt32LE(0x171,8);
      vgm.writeUInt32LE(204,0x34);vgm.writeUInt32LE(4194304,0x80);vgm.set(commands,256);
      await page.locator('#reference-files').setInputFiles({name:'pulse.vgz',mimeType:'application/gzip',buffer:require('node:zlib').gzipSync(vgm)});
      assert.equal(await page.locator('#reference-status').textContent(),'Ready');
      await page.locator('#reference-play').click();await audible();
      await page.waitForFunction(()=>Math.abs(window.blockHz-2048)<64);
      await page.locator('#spectrum').click();
      assert.equal(await page.locator('#output-plot').getAttribute('aria-label'),'Output spectrum');
      await page.locator('#reference-stop').click();
      const args=process.argv.slice(process.argv.indexOf('--reference-tracks')+1);
      const vg=args.find(path=>/\.vg[mz]$/i.test(path));
      if (vg) {
        await page.locator('#reference-files').setInputFiles(vg);
        await page.evaluate(()=>window.scheduled=[]);
        await page.locator('#reference-play').click();
        await tab('dmgapu');
        await page.waitForFunction(()=>document.querySelector('#apu-voices').textContent.includes('VGM writes') && window.scheduled.length>=35);
        const scheduled=await page.evaluate(()=>window.scheduled);
        assert(scheduled.every(([at,d,lead],i)=>lead>=0 && (!i || Math.abs(at-scheduled[i-1][0]-scheduled[i-1][1])<1e-6)));
        await audible();await page.locator('#reference-stop').click();
      }
      const tracks=args.filter(path=>path!==vg);
      if (tracks.length) {
        await page.waitForTimeout(120);
        await page.locator('#reference-files').setInputFiles(tracks);
        await page.locator('#reference-play').click();
        await page.waitForFunction(()=>document.querySelector('#reference-status').textContent==='Playing');
        await audible();
        await tab('direct');
        await page.waitForFunction(()=>document.querySelector('#fifo-a').previousElementSibling.textContent.includes('Timer'));
        if (tracks.some(path=>/Ace Combat|Solitude/.test(path))) {
          await tab('psg');
          await page.waitForFunction(()=>document.querySelector('#gsf-psg #apu-voices')?.textContent.includes('GSF registers'));
          await tab('pcm');
          await page.waitForFunction(()=>document.querySelector('#voice-readout').textContent.includes('Hz'));
          await page.locator('#voices .active').first().click();
          assert.equal(await page.locator('#pcm-slot-detail').count(),0);
          for (const panel of ['adsr','lfo','group']) {
            await tab(panel==='group'?'mapping':panel);
            await page.locator('#gsf-'+panel+' tbody tr').first().waitFor();
          }
          assert.ok(await page.locator('#group-bank').isHidden());
        }
        await page.locator('#reference-stop').click();
      }
      assert.deepEqual(errors,[]);console.log('Reference playback reaches the shared output analyser.');return;
    }
    if (process.argv.includes('--master-volume')) {
      for (const width of [390,768,1280]) {
        await page.setViewportSize({width,height:800});
        for (const mode of ['synth','code']) {
          await page.locator('#'+mode+'-mode').click();
          const tabs=page.locator('#top-tabs');
          const rect=await tabs.boundingBox();
          const bar=await page.locator('.master-volume').boundingBox();
          const switches=await page.locator('.switches').boundingBox();
          assert.ok(bar.y>=switches.y+switches.height-1 && bar.y+bar.height<=rect.y);
          await page.locator('.master-volume').evaluate(el=>el.hidden=true);
          assert.deepEqual(await tabs.boundingBox(),rect);
          await page.locator('.master-volume').evaluate(el=>el.hidden=false);
        }
      }
      await page.evaluate(()=>{
        const create=AudioContext.prototype.createGain;
        window.testGains=[];
        AudioContext.prototype.createGain=function() {
          const node=create.call(this);window.testGains.push(node);return node;
        };
      });
      await page.locator('#master-volume').fill('480');
      await tab('mixer');
      await page.locator('#mix-volume').fill('50');
      await page.locator('#apu-volume').fill('200');
      await page.evaluate(async()=>{const chip=await useSoundChip('mp2k');chip.noteOn(CH1,60);});
      await page.waitForFunction(()=>window.testGains.length===3 &&
        Math.abs(window.testGains[1].gain.value-4.8)<0.001 && window.testGains[0].gain.value===0.5 && window.testGains[2].gain.value===2);
      await page.locator('#master-volume').fill('0');
      await page.waitForFunction(()=>window.testGains[1].gain.value<0.001 && window.testGains[0].gain.value===0.5 && window.testGains[2].gain.value===2);
      assert.deepEqual(errors,[]);
      console.log('Master below workspace switches preserves tab bounds in both modes and controls independent live output gain.');
      return;
    }
    if (process.argv.includes('--pan-lfo')) {
      await tab('lfo');
      await page.locator('#tracks').getByRole('button',{name:'CH1',exact:true}).click();
      await page.evaluate(async()=>{
        const p=await useSoundChip('mp2k');
        p.setPreset(CH1,'/demo-loop-bass.wav.json');
        p.setPanLfo(CH1,17,31,4);
      });
      assert.equal(await page.locator('#lfo-target').inputValue(),'pan');
      assert.equal(await page.locator('#lfo-delay').inputValue(),'4');
      await page.keyboard.down('g');
      for (const sign of [1,-1]) await page.waitForFunction(sign=>
        sign*Number(document.querySelector('#lfo-offset').textContent)>0,sign);
      await page.evaluate(async()=>(await useSoundChip('mp2k')).setPan(CH1,32));
      await page.waitForFunction(()=>window.track1.pan===32);
      await page.evaluate(async()=>(await useSoundChip('mp2k')).setVolumeLfo(CH1,17,31,4));
      assert.equal(await page.locator('#lfo-target').inputValue(),'volume');
      for (const sign of [1,-1]) await page.waitForFunction(sign=>
        document.querySelector('#lfo-unit').textContent==='volume units' &&
        sign*Number(document.querySelector('#lfo-offset').textContent)>0,sign);
      await page.keyboard.up('g');
      await page.locator('#lfo-target').selectOption('pitch');
      assert.ok(await page.locator('#lfo-delay').isDisabled());
      assert.deepEqual(errors,[]);
      console.log('Keyboard PCM pan modulation, live pan, Code and LFO target controls passed.');
      return;
    }
    if (stress) {
      await tab('setting');
      await page.locator('#voice-limit').selectOption('12');
      await page.locator('#output-rate').selectOption('704');
      await tab('pcm');
      await page.locator('#tracks').getByRole('button',{name:'CH1',exact:true}).click();
      await page.evaluate(async()=>{
        const chip=await useSoundChip('mp2k');
        for (let track=0;track<12;track++) chip.setPreset(track,'/demo-loop-bass.wav.json');
        chip.setSquare1(12);chip.setSquare2(13);chip.setWave(14);chip.setNoise(15,7);
        chip.setPitchLfo(CH1,13,16);
        for (let track=0;track<16;track++) chip.noteOn(track,48+track);
      });
      await page.waitForFunction(()=>document.querySelectorAll('#voices .voice.active').length===12);
      await page.locator('#voices button').first().click();
      await tab('dmgapu');
      await page.waitForFunction(()=>document.querySelectorAll('#apu-voices tr[data-active]').length===4);
      const views={setting:[],direct:['fifoWave'],lfo:['lfoState'],pcm:['slotState','playhead']};
      const stats=[];
      const playback=()=>page.evaluate(()=>{
        const s=window.testAudio.playbackStats;
        return s ? {underruns:s.underrunEvents,duration:s.underrunDuration} : null;
      });
      const before=await playback();
      for (let round=0;round<8;round++) for (const [view,active] of Object.entries(views)) {
        await tab(view);
        await page.waitForTimeout(150); // Drain messages posted before the tab changed.
        const snapshot=()=>page.evaluate(()=>({...window.monitorCounts}));
        const start=await snapshot();
        await page.waitForTimeout(850);
        const end=await snapshot();
        for (const type of ['slotState','playhead','lfoState','fifoWave']) {
          assert.equal((end[type]??0)>(start[type]??0),active.includes(type),view+' / '+type);
        }
        const {realtimeData}=await devtools.send('WebAudio.getRealtimeData',{contextId});
        stats.push({view,...realtimeData});
      }
      assert.equal(await page.evaluate(()=>window.processorFailed===true),false);
      assert.deepEqual(errors,[]);
      for (const view of Object.keys(views)) {
        const group=stats.filter(row=>row.view===view);
        console.log(view,'max sampled render capacity',Math.max(...group.map(row=>row.renderCapacity)),
          'mean callback interval (s)',group.reduce((sum,row)=>sum+row.callbackIntervalMean,0)/group.length);
      }
      console.log('Main-thread update handler times (ms)',await page.evaluate(()=>Object.fromEntries(
        Object.entries(window.updateCosts).map(([kind,costs])=>{
          costs.sort((a,b)=>a-b);
          return [kind,{count:costs.length,p95:costs[Math.ceil(costs.length*.95)-1],max:costs.at(-1)}];
        }))));
      const after=await playback();
      if (before?.underruns!==undefined) assert.equal(after.underruns,before.underruns,'new browser underruns');
      console.log('Chromium',browser.version(),'sample rate',await page.evaluate(()=>testAudio.sampleRate),
        'playback stats before / after',before,after);
      return;
    }
    async function checkAllocationDisplay() {
      await tab('pcm');
      const summary=page.locator('#pcm-voice-list > summary');
      const first=page.locator('#voices button').first();
      assert.ok((await first.boundingBox()).height<=38);
      await page.evaluate(async()=>{
        const chip=await useSoundChip('mp2k');
        chip.setPreset(CH1,null);chip.noteOn(CH1,60);chip.noteOn(CH1,64);
      });
      const expectUsed=text=>page.waitForFunction(value=>document.querySelector('#pcm-slot-count').textContent===value,text);
      await expectUsed('2 / 8 in use');
      assert.equal(await page.locator('#voices .active').filter({hasText:'CH1'}).count(),2);
      await page.evaluate(async()=>{const chip=await useSoundChip('mp2k');chip.noteOff(CH1);});
      await expectUsed('0 / 8 in use');
      await summary.click();
      assert.ok(await first.isHidden());
      await summary.click();
      await tab('setting');
      await page.locator('#voice-limit').selectOption('1');
      await tab('pcm');
      assert.equal(await page.locator('#pcm-conflicts').count(),0);
      await page.evaluate(async()=>{
        const chip=await useSoundChip('mp2k');
        chip.setPreset(CH1,null);
        chip.noteOn(CH1,60,{priority:12,velocity:83});
      });
      const slot=page.locator('#voices .voice').first();
      await page.waitForFunction(()=>document.querySelector('#voices .voice').title.includes('Play C4 · Vel 83 · Pri 12'));
      assert.match(await slot.textContent(),/C4 · CH1 · Reed/);
      await page.evaluate(async()=>{
        const chip=await useSoundChip('mp2k');
        chip.noteOn(CH2,62,{priority:9});
        chip.noteOn(CH1,64,{priority:13});
        chip.noteOff(CH1,64);
        chip.noteOn(CH2,67,{priority:2});
      });
      await page.evaluate(async()=>{
        const chip=await useSoundChip('mp2k');
        chip.noteOff(CH2,67);
        chip.noteOn(CH1,69);chip.noteOff(CH1,69);
      });
      await page.waitForFunction(()=>!document.querySelector('#voices .active'));
      await tab('setting');await page.locator('#voice-limit').selectOption('8');
      assert.deepEqual(errors,[]);
      console.log('Compact PCM cards and voice allocation playback passed.');
    }
    async function checkSlotInspector() {
      await tab('pcm');
      await page.locator('#piano').click();
      const listHeight=()=>page.locator('#pcm-voice-list').evaluate(node=>node.getBoundingClientRect().height);
      for (const width of [420,1100]) {
        await page.setViewportSize({width,height:850});
        const idleHeight=await listHeight();
        await page.keyboard.down('a');
        try {
          await page.waitForFunction(()=>document.querySelector('#voice-readout').textContent.includes('Hz'));
          assert.equal(await listHeight(),idleHeight,'key down at '+width+'px');
        } finally {await page.keyboard.up('a');}
        await page.waitForFunction(()=>!document.querySelector('#voice-readout').textContent);
        assert.equal(await listHeight(),idleHeight,'key up at '+width+'px');
      }
      const slots=page.locator('#voices button');
      await slots.nth(0).click();
      await page.evaluate(async()=>{
        const chip=await useSoundChip('mp2k');
        for (const track of [CH1,CH2]) chip.setPreset(track,'/demo-loop-bass.wav.json');
        chip.setPan(CH1,0);chip.setPan(CH2,127);
        chip.noteOn(CH1,48);chip.noteOn(CH2,60);
      });
      async function expectSlot(track,hz) {
        await page.waitForFunction(({track,hz})=>{
          const summary=document.querySelector('#voice-readout').textContent;
          const gains=/Gain (\d+) \/ (\d+)/.exec(summary);
          return summary.includes('CH'+track+' · ') && summary.includes(hz.toFixed(1)+' Hz') && gains &&
            (track===1 ? +gains[1]>+gains[2] : +gains[2]>+gains[1]);
        },{track,hz});
      }
      await expectSlot(1,8192);
      await slots.nth(1).click();
      await expectSlot(2,16384);
      await page.evaluate(async()=>{const chip=await useSoundChip('mp2k');chip.noteOff(CH2);});
      await expectSlot(1,8192);
      await tab('setting');
      await page.evaluate(async()=>{
        const chip=await useSoundChip('mp2k');
        chip.setBendRange(CH1,12);chip.setPitchBend(CH1,-64);
      });
      await tab('pcm');
      await expectSlot(1,4096);
      await slots.nth(0).click();
      assert.equal(await page.locator('#pcm-slot-detail').count(),0);
      await page.evaluate(async()=>{const chip=await useSoundChip('mp2k');chip.noteOff(CH1);});
      assert.deepEqual(errors,[]);
      console.log('Selected PCM slot tracks independent readers and opposite gains for two voices sharing one WAV.');
    }
    async function checkApuOverview() {
      await tab('dmgapu');
      await page.evaluate(async()=>{
        const chip=await useSoundChip('mp2k');
        chip.setSquare1(CH1,2,{attack:0,decay:0,sustain:15,release:0},0);
        chip.setSquare2(CH2);chip.setWave(CH3);chip.setNoise(CH4,7);
        chip.setPan(CH1,0);chip.setPan(CH2,127);
        for (const track of [CH1,CH2,CH3,CH4]) chip.noteOn(track,72);
      });
      await page.waitForFunction(()=>{
        const rows=[...document.querySelectorAll('#apu-voices tbody tr')].map(row=>[...row.cells].map(cell=>cell.textContent));
        return rows.every((row,i)=>row[1]==='CH'+(i+1)) &&
          rows[0][6]==='L' && /^[1-9]\d*% \/ 0%$/.test(rows[0][8]) &&
          rows[1][6]==='R' && /^0% \/ [1-9]\d*%$/.test(rows[1][8]) &&
          rows[0][7]==='0x00' && rows[1][7]==='—' && Number(rows[2][5])>0 &&
          rows[3][5]==='NR43 0x1C · 7 bit';
      });
      for (const index of [0,1,2]) await page.locator('#apu-'+index+'-frequency').fill('1536');
      await page.locator('#apu-3-shift').fill('4');
      await page.locator('#apu-3-divider').fill('2');
      await page.locator('#apu-3-width').fill('0');
      await page.waitForFunction(()=>{
        const rows=document.querySelector('#apu-voices tbody').rows;
        return [0,1,2].every(i=>rows[i].cells[5].textContent==='512') &&
          rows[3].cells[5].textContent==='NR43 0x42 · 15 bit';
      });
      await page.evaluate(async()=>{const chip=await useSoundChip('mp2k');chip.setPan(CH3,127);});
      await page.waitForFunction(()=>document.querySelector('#apu-voices tbody').rows[2].cells[6].textContent==='R');
      await page.evaluate(async()=>{const chip=await useSoundChip('mp2k');for (const ch of [CH1,CH2,CH3,CH4]) chip.noteOff(ch);});
      await page.waitForFunction(()=>!document.querySelector('#apu-voices tr[data-active]'));
      assert.deepEqual(errors,[]);
      await tab('psg');
      await page.locator('#tracks').getByRole('button',{name:'CH4',exact:true}).click();
      await page.locator('#assign-noise').click();
      await usePiano();
      await page.keyboard.down('a');
      await page.locator('#psg-live #apu-3-shift').fill('5');
      await page.waitForFunction(()=>window.kitNoise>>4===5);
      await page.keyboard.up('a');
      await page.waitForFunction(()=>document.querySelector('#apu-3-shift').matches(':disabled'));
      await page.keyboard.down('a');
      await page.waitForFunction(()=>window.kitNoise!==undefined && window.kitNoise>>4===0);
      await page.keyboard.up('a');
      console.log('PSG register sliders edit held voices; the next keyboard note uses the preset.');
      console.log('DMG APU overview reports four owners, period, noise width, sweep and live stereo routing.');
    }
    async function checkEnvelopeWidth() {
      const previous=page.viewportSize();
      await tab('pcm');
      await page.locator('#synth-preset').selectOption({label:'reed.json'});
      await tab('adsr');
      for (const width of [390,1280]) {
        await page.setViewportSize({width,height:800});
        for (const field of ['attack','decay','sustain','release']) {
          const slider=page.getByRole('slider',{name:field+' amount',exact:true});
          const input=page.getByRole('spinbutton',{name:field,exact:true});
          const original=await input.inputValue();
          for (const value of ['100','255']) {
            await slider.fill(value);
            assert.equal(await input.inputValue(),value);
            assert.ok(await input.evaluate(el=>{
              const style=getComputedStyle(el),ctx=document.createElement('canvas').getContext('2d');
              ctx.font=style.fontSize+' '+style.fontFamily;
              return el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)>=ctx.measureText(el.value).width;
            }),field+' must fit '+value+' at '+width+'px');
          }
          await slider.fill(original);
        }
      }
      await page.setViewportSize(previous);
    }
    if (process.argv.includes('--envelope-width')) {await checkEnvelopeWidth();return;}
    if (process.argv.includes('--apu-overview')) {await checkApuOverview();return;}
    if (process.argv.includes('--slot-inspector')) {await checkSlotInspector();return;}
    if (process.argv.includes('--allocation-display')) {await checkAllocationDisplay();return;}
    async function checkFactoryExamples() {
      async function freshExample(id) {
        await page.locator('#synth-mode').click();
        if (!await page.locator('#files-pane').isVisible()) await page.locator('#files-toggle').click();
        await page.getByLabel('Menu',{exact:true}).click();
        await page.locator('#new-cassette').click();
        await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
        const button=page.locator('#example-files [data-example="'+id+'"]');
        if (!await button.isVisible()) await button.locator('xpath=ancestor::details/summary').click();
        await button.click();
        assert.equal(await page.locator('#example').inputValue(),id);
      }
      const done=()=>page.waitForFunction(()=>document.querySelector('#status').textContent==='Done');
      await freshExample('fixed-vs-pitched');
      await page.locator('#run').click();
      for (const fixed of [true,false]) {
        let previousHz=0;
        for (const key of [48,52,55,60]) {
          await page.waitForFunction(key=>window.pcmVoices?.some(v=>v[0]==='demo-loop-bass.wav' && v[1]===key),key);
          const hz=await page.evaluate(key=>window.pcmVoices.find(v=>v[1]===key)[5],key);
          if (fixed) assert.equal(hz,2**23); // The fixed reader advances one byte per sample.
          else {assert.ok(hz>previousHz); previousHz=hz;}
        }
      }
      await done();
      await tab('pcm');
      for (const [ch,fixed] of [['CH1',true],['CH2',false]]) {
        await page.locator('#tracks').getByRole('button',{name:ch,exact:true}).click();
        await page.keyboard.down('a');
        await page.waitForFunction(fixed=>window.pcmVoices?.some(v=>v[0]==='demo-loop-bass.wav' &&
          (v[5]===2**23)===fixed),fixed);
        await page.keyboard.up('a');
      }
      // Import the same bytes under a user's filename, compare, export and restore.
      const {demoFiles}=await import('../tetorica-gba-mp2k-synth/pcm-demo.mjs');
      const wav='My loop.wav';
      await page.locator('#import').setInputFiles({name:wav,mimeType:'audio/wav',
        buffer:Buffer.from(demoFiles().get('demo-loop-bass.wav'))});
      await page.waitForFunction(wav=>document.querySelector('#sample-name').textContent===wav,wav);
      await page.locator('#compare-wav').click();
      await page.getByLabel('Menu',{exact:true}).click();
      const download=page.waitForEvent('download');
      await page.locator('#export-cassette').click();
      const zip=await fs.readFile(await (await download).path());
      await page.locator('#cassette-file').setInputFiles({name:'pcm-pair.zip',mimeType:'application/zip',buffer:zip});
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
      await tab('pcm');
      for (const [ch,mode] of [['CH1','Fixed'],['CH2','Pitched']]) {
        await page.locator('#tracks').getByRole('button',{name:ch,exact:true}).click();
        await page.keyboard.down('a');
        await page.keyboard.down('d');
        await page.waitForFunction(({ch,mode,wav})=>{
          const text=document.querySelector('#wave-voice').textContent;
          return text.startsWith(ch+' · Voice ') && text.includes(wav+' · '+mode) && text.endsWith('Hz read rate');
        },{ch,mode,wav});
        await page.keyboard.up('d');
        await page.keyboard.up('a');
      }
      await freshExample('held-bend');
      await page.locator('#run').click();
      await page.waitForFunction(()=>window.pcmVoices?.length===2 && window.ch1Bend===0);
      const readers=await page.evaluate(()=>window.pcmVoices.map(v=>({id:v[6],frequency:v[5]})));
      const fixed=readers.find(v=>v.frequency===2**23);
      const pitched=readers.find(v=>v.frequency!==2**23);
      assert.ok(fixed && pitched);
      for (const bend of [-64,0]) {
        await page.waitForFunction(({fixed,pitched,bend})=>{
          const rate=id=>window.pcmVoices.find(v=>v[6]===id)?.[5];
          return window.ch1Bend===bend && rate(fixed.id)===fixed.frequency &&
            rate(pitched.id)===(bend===0 ? pitched.frequency : Math.floor(pitched.frequency/2));
        },{fixed,pitched,bend},{timeout:4000});
      }
      await done();
      await page.waitForFunction(()=>window.pcmVoices.length===0);
      await freshExample('pitch-lfo');
      await tab('lfo');
      await page.locator('#run').click();
      await page.waitForFunction(()=>window.pcmVoices?.length===1 && window.pcmVoices[0][0]==='demo-loop-bass.wav' &&
        window.pcmVoices[0][5]===16384 && document.querySelector('#lfo-offset').textContent==='0');
      const id=await page.evaluate(()=>window.pcmVoices[0][6]);
      for (const sign of [1,-1]) await page.waitForFunction(({sign,id})=>
        sign*Number(document.querySelector('#lfo-offset').textContent)>0 &&
        window.pcmVoices?.some(v=>v[6]===id && sign*(v[5]-16384)>0),{sign,id});
      await page.waitForFunction(id=>document.querySelector('#lfo-depth').value==='0' &&
        document.querySelector('#lfo-offset').textContent==='0' &&
        window.pcmVoices?.some(v=>v[6]===id && v[5]===16384),id);
      await done();
      const editor=page.locator('#code');
      await editor.fill((await editor.inputValue()).replace('const depth = 12;', 'const depth = 24;'));
      await page.locator('#run').click();
      await page.waitForFunction(()=>Math.abs(Number(document.querySelector('#lfo-offset').textContent))>0.75);
      await done();
      await freshExample('tempo-duet');
      await page.locator('#run').click();
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[1]===48));
      await page.waitForFunction(()=>window.squareChannels?.[2]?.key===67);
      await page.waitForFunction(()=>window.squareChannels?.[1]?.key===60);
      await done();
      await freshExample('boundary');
      await page.locator('#run').click();
      await done();
      assert.equal(await page.locator('#allocation-result').textContent(),'Update 15 → Voice 4 · Update 16 → Voice 1');
      await freshExample('tail');
      await page.locator('#run').click();
      await page.waitForFunction(()=>window.pcmVoices?.some(v=>v[0]==='demo-bass.wav'));
      await page.waitForFunction(()=>document.querySelector('#voices [data-stage=tail]'));
      await done();
      assert.deepEqual(errors,[]);
      console.log('Fresh cassettes play the held-note LFO, two-track program changes, allocation boundary and pseudo echo from Files.');
    }
    if (process.argv.includes('--factory-examples')) {await checkFactoryExamples();return;}
    async function checkCompiledScore() {
      await tab('code');
      const errorsByEvent=await page.evaluate(async()=>{
        const chip=await useSoundChip('mp2k');
        const start={frame:0,track:CH1,note:'C4'};
        const messages=[];
        for (const bad of [null,{frame:2,track:CH3,note:'H4'},
          {frame:2,track:CH3,note:'E4',bank:127,program:127}]) {
          try {await chip.scheduleNotes([start,bad]);}
          catch(error) {messages.push(error.message);}
        }
        return messages;
      });
      assert.match(errorsByEvent[0],/Scheduled event 1: Expected an event object/);
      assert.match(errorsByEvent[1],/event 1 · CH3 · update 2.*MIDI key/);
      assert.match(errorsByEvent[2],/event 1 · CH3 · update 2.*Empty voice program 127\/127/);
      await page.locator('#example').selectOption('scheduled-echo');
      await page.locator('#run').click();
      await page.waitForFunction(()=>window.pcmVoices?.some(([,key])=>key===60));
      await page.waitForFunction(()=>window.squareChannels?.[2]?.key===67);
      await page.waitForFunction(()=>document.querySelector('#status').textContent==='Done');
      assert.deepEqual(errors,[]);
      console.log('Compiled Reed and Square 2 phrase plays after malformed batches are rejected with event locations.');
    }
    if (process.argv.includes('--compiled-score')) {await checkCompiledScore();return;}
    if (process.argv.includes('--song-timing')) {
      const song='last-beat-rest.json',bpm=page.locator('#arr-bpm'),end=page.locator('#arr-end');
      const tempo=page.locator('#arr-tempo'),at=page.locator('#arr-tempo-tick'),rate=page.locator('#arr-tempo-bpm');
      const score=async()=>JSON.parse(await page.locator('#score-json').inputValue());
      await page.locator('#song-files button').filter({hasText:song}).click();
      await page.getByText('Timing',{exact:true}).click();
      await bpm.fill('128');await bpm.press('Tab');
      await end.fill('');await page.locator('#arr-set-end').click();
      assert.equal((await score()).patterns.verse.endTick,undefined);
      await end.fill('192');await page.locator('#arr-set-end').click();
      await tempo.selectOption('0');await page.locator('#arr-del-tempo').click();
      assert.deepEqual((await score()).patterns.verse.tempos,[]);
      await at.fill('72');await rate.fill('100');await page.locator('#arr-set-tempo').click();
      await at.fill('96');await rate.fill('90');await page.locator('#arr-set-tempo').click();
      const edited=await score();
      assert.equal(edited.bpm,128);assert.equal(edited.patterns.verse.endTick,192);
      assert.deepEqual(edited.patterns.verse.tempos,[{tick:96,bpm:90}]);
      if (await page.locator('#file-save').isEnabled()) await page.locator('#file-save').click();
      await page.getByLabel('Menu',{exact:true}).click();
      const downloading=page.waitForEvent('download');await page.locator('#export-cassette').click();
      const bytes=await fs.readFile(await (await downloading).path());
      await page.getByLabel('Menu',{exact:true}).click();await page.locator('#new-cassette').click();
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
      await page.locator('#cassette-file').setInputFiles({name:'timing.zip',mimeType:'application/zip',buffer:bytes});
      await page.waitForFunction(name=>document.querySelector('#score-select').value===name,song);
      assert.deepEqual(await score(),edited);
      const lastFrame=await page.evaluate(async song=>{
        const {compileSong}=await import('./pcm-song.mjs');
        return compileSong(song).endFrame;
      },edited);
      await page.locator('#score-play').click();
      await page.waitForFunction(()=>document.querySelector('#score-position').textContent.includes('128 BPM'));
      await page.waitForFunction(()=>document.querySelector('#score-position').textContent.includes('90 BPM'));
      await page.waitForFunction(()=>document.querySelector('#score-position').textContent.includes('90 BPM') &&
        [...document.querySelectorAll('#score-tracks tr')].every(row=>row.lastChild.textContent==='—'));
      await page.waitForFunction(end=>{
        const pos=document.querySelector('#score-position').textContent;
        return pos.includes('128 BPM') && Number(pos.match(/· (\d+) \/ ∞/)?.[1])>=end;
      },lastFrame);
      await page.locator('#score-stop').click();
      assert.deepEqual(errors,[]);
      console.log('Tempo editing, final rest, cassette restore and loop restart passed.');return;
    }
    async function checkSongFiles() {
      await page.locator('#song-files button').filter({hasText:'first-duet.json'}).click();
      assert.ok(await page.locator('#sequencer-panel').isVisible());
      assert.ok(await page.locator('#pcm-panel').isVisible());
      assert.equal(await page.locator('#bottom-tabs [aria-pressed=true]').textContent(),'Sequencer');
      await page.click('#code-mode');
      await page.locator('#song-files button').filter({hasText:'first-duet.json'}).click();
      assert.equal(await page.locator('#top-tabs [aria-pressed=true]').textContent(),'Sequencer');
      assert.ok(await page.locator('#sequencer-panel').isVisible());
      assert.ok(await page.locator('#code-panel').isHidden());
      assert.ok(await page.locator('#track-panel').isHidden());
      await page.locator('#score-play').click();
      await page.waitForFunction(()=>document.querySelector('#score-message').textContent || document.querySelector('#score-position').textContent.includes('108 BPM'));
      assert.equal(await page.locator('#score-message').textContent(),'');
      await page.waitForFunction(()=>document.querySelector('#score-position').textContent.includes('108 BPM') &&
        document.querySelector('#score-tracks').textContent.includes('48'));
      await page.locator('#score-pause').click();
      await page.waitForFunction(()=>document.querySelector('#score-pause').textContent==='Resume');
      await page.getByText('Edit song JSON',{exact:true}).click();
      const revised=JSON.parse(await page.locator('#score-json').inputValue());
      revised.tempos[0].bpm=96;
      await page.locator('#score-json').fill(JSON.stringify(revised));
      await page.locator('#score-apply').click();
      await page.getByText('Edit song JSON',{exact:true}).click();
      await page.locator('#score-pause').click();
      await page.waitForFunction(()=>document.querySelector('#score-position').textContent.includes('84 BPM'));
      await page.locator('#score-stop').click();
      await page.waitForFunction(()=>document.querySelector('#score-position').textContent==='Idle');
      assert.deepEqual(errors,[]);
      console.log('Song file playback follows both tempos, reports sounding keys and supports pause, resume and stop.');
      await page.locator('#new-song').click();
      await page.locator('#song-template').selectOption('first-duet.json');
      await page.locator('#song-filename').fill('song-1.json');
      await page.locator('#song-form').getByRole('button',{name:'Add song'}).click();
      assert.equal(await page.locator('#score-select').inputValue(),'song-1.json');
      const score=async()=>JSON.parse(await page.locator('#score-json').inputValue());
      await page.locator('#event-track').selectOption('1');
      await page.locator('#event-pitch').fill('F#4');
      await page.locator('#event-tick').fill('2');
      await page.locator('#event-duration').fill('6');
      await page.locator('#event-velocity').fill('87');
      await page.locator('#event-apply').click();
      assert.deepEqual((await score()).tracks[1].notes.at(-1),{tick:2,note:'F#4',duration:6,velocity:87});
      await page.locator('#event-pitch').fill('invalid');
      await page.locator('#event-apply').click();
      assert.match(await page.locator('#score-message').textContent(),/pitch/);
      assert.equal((await score()).tracks[1].notes.at(-1).note,'F#4');
      await page.locator('#event-pitch').fill('66');
      await page.locator('#event-apply').click();
      assert.equal((await score()).tracks[1].notes.at(-1).note,66);
      await page.locator('#event-delete').click();
      assert.equal((await score()).tracks[1].notes.length,2);
      await page.locator('#event-kind').selectOption('changes');
      await page.locator('#event-control').selectOption('pitchLfo');
      await page.locator('#event-value').fill('4');
      await page.locator('#event-second').fill('17');
      await page.locator('#event-apply').click();
      assert.deepEqual((await score()).tracks[1].changes,[{tick:0,control:'pitchLfo',value:{speed:4,depth:17}}]);
      await page.getByText('Edit song JSON',{exact:true}).click();
      const edited=JSON.parse(await page.locator('#score-json').inputValue());
      edited.bpm=99;
      await page.locator('#score-json').fill(JSON.stringify(edited));
      await page.locator('#score-apply').click();
      await page.locator('#arr-name').fill('Coda');
      await page.locator('#arr-new').click();
      assert.deepEqual((await score()).patterns.Main.tracks,edited.tracks);
      assert.equal(await page.locator('#event-pattern').inputValue(),'Coda');
      await page.locator('#event-kind').selectOption('notes');
      await page.locator('#event-pitch').fill('E4');
      await page.locator('#event-apply').click();
      await page.locator('#arr-add').click();
      await page.locator('#arr-up').click();
      assert.deepEqual((await score()).order,[{call:'Coda'},{call:'Main'}]);
      await page.locator('#arr-down').click();
      await page.locator('#arr-repeat').fill('2');
      await page.locator('#arr-count').click();
      await page.locator('#arr-from').selectOption('1');
      await page.locator('#arr-to').selectOption('0');
      await page.locator('#arr-loop').click();
      assert.match(await page.locator('#score-message').textContent(),/Loop start/);
      assert.deepEqual((await score()).order,[{call:'Main'},{call:'Coda',repeat:2}]);
      await page.locator('#arr-to').selectOption('1');
      await page.locator('#arr-loop').click();
      const arranged=await score();
      assert.deepEqual(arranged.order,[{call:'Main'},{label:'loop'},{call:'Coda',repeat:2},{jump:'loop'}]);
      if (await page.locator('#file-save').isEnabled()) await page.locator('#file-save').click();
      await page.getByLabel('Menu',{exact:true}).click();
      const downloading=page.waitForEvent('download');
      await page.locator('#export-cassette').click();
      const restored=await fs.readFile(await (await downloading).path());
      await page.getByLabel('Menu',{exact:true}).click();
      await page.locator('#new-cassette').click();
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
      await page.locator('#cassette-file').setInputFiles({name:'score.zip',mimeType:'application/zip',buffer:restored});
      await page.waitForFunction(()=>document.querySelector('#score-select').value==='song-1.json');
      assert.deepEqual(await score(),arranged);
      const firstPass=await page.evaluate(async()=>{
        const chip=await useSoundChip('mp2k');
        return chip.compileSong(chip.readSong('/songs/song-1.json')).endFrame;
      });
      await page.locator('#score-play').click();
      await page.waitForFunction(end=>Number(document.querySelector('#score-position').textContent.match(/· (\d+) \/ ∞/)?.[1])>end &&
        document.querySelector('#score-tracks').textContent.includes('64') &&
        document.querySelector('#score-position').textContent.includes('99 BPM'),firstPass);
      await page.locator('#score-stop').click();
      await page.locator('#arr-clear').click();
      assert.deepEqual((await score()).order,[{call:'Main'},{call:'Coda',repeat:2}]);
      await tab('code');
      await page.locator('#code').fill('const m=await useSoundChip("mp2k");await m.playSong(m.readSong("/songs/song-1.json"));');
      await page.locator('#run').click();
      await page.waitForFunction(()=>document.querySelector('#score-position').textContent.includes('song-1.json') &&
        document.querySelector('#score-position').textContent.includes('99 BPM'));
      await page.waitForFunction(()=>document.querySelector('#status').textContent==='Done');
      await tab('sequencer');
      const patternSong={version:1,patterns:{
        rest:{tracks:[],endTick:24},
        lead:{tracks:[{channel:3,notes:[{tick:0,note:'C4',duration:8,priority:9},{tick:8,note:'C4',duration:4,tie:true}]}]}
      },order:[{call:'rest'},{call:'lead'}]};
      await page.locator('#score-json').fill(JSON.stringify(patternSong));
      assert.ok(await page.locator('#event-apply').isDisabled());
      await page.locator('#score-apply').click();
      await page.locator('#event-pattern').selectOption('lead');
      await page.locator('#event-kind').selectOption('notes');
      await page.locator('#event-index').selectOption('1');
      assert.ok(await page.locator('#event-velocity').isDisabled());
      await page.locator('#event-duration').fill('12');
      await page.locator('#event-apply').click();
      patternSong.patterns.lead.tracks[0].notes[1].duration=12;
      assert.deepEqual(await score(),patternSong);
      console.log('Note and control editing, cassette playback and tied notes in patterns pass.');
      assert.deepEqual(errors,[]);
    }
    async function checkTransportParity() {
      await page.locator('#song-files button').filter({hasText:'first-duet.json'}).click();
      const editor=page.locator('#score-json');
      if (!await editor.isVisible()) await page.getByText('Edit song JSON',{exact:true}).click();
      const changes=[
        {tick:0,control:'volume',value:96},{tick:0,control:'pan',value:20},
        {tick:48,control:'volume',value:73},{tick:48,control:'pan',value:114},
        {tick:48,control:'program',value:2}
      ];
      const score={version:1,bpm:120,tracks:[{channel:0,changes,notes:[
        {tick:0,duration:44,note:'C3'},{tick:48,duration:96,note:'E4'}
      ]}]};
      async function applyScore() {
        await editor.fill(JSON.stringify(score));
        await page.locator('#score-apply').click();
        assert.equal(await page.locator('#score-message').textContent(),'Applied');
      }
      // Read the transport table and independent probes of the running instrument.
      async function expectStage(program,volume,pan,key) {
        await page.waitForFunction(({program,volume,pan,key})=>{
          const cells=document.querySelector('#score-tracks tr')?.cells;
          return cells?.[0].textContent==='CH1' && cells[1].textContent==='0 / '+program &&
            Number(cells[2].textContent)===volume && Number(cells[3].textContent)===pan &&
            cells[4].textContent.split(', ').includes(String(key)) &&
            window.track1?.volume===volume && window.track1.pan===pan &&
            (program===0 ? window.pcmVoices?.some(([,pitch])=>pitch===key) : window.squareChannels?.[2]?.key===key);
        },{program,volume,pan,key});
      }
      await applyScore();
      for (const source of ['Sequencer','Code']) {
        if (source==='Sequencer') await page.locator('#score-play').click();
        else {
          await tab('code');
          await page.locator('#code').fill('const chip=await useSoundChip("mp2k");await chip.playSong(chip.readSong("/songs/first-duet.json"));');
          await page.locator('#run').click();
          await tab('sequencer');
        }
        await expectStage(0,96,20,48);
        await page.locator('#score-pause').click();
        await page.waitForFunction(()=>document.querySelector('#score-pause').textContent==='Resume');
        changes[2].value=38;
        await applyScore();
        await page.locator('#score-pause').click();
        await expectStage(2,73,114,64);
        await page.waitForFunction(()=>document.querySelector('#score-position').textContent==='Idle');
        if (source==='Sequencer') {changes[2].value=73;await applyScore();}
      }
      await page.locator('#score-play').click();
      await expectStage(2,38,114,64);
      await page.locator('#score-stop').click();
      await page.waitForFunction(()=>document.querySelector('#score-tracks').rows.length===0);
      assert.deepEqual(errors,[]);
      console.log('Sequencer and Code follow the same PCM/PSG program, notes, volume and pan. Paused score edits take effect on the next play.');
    }
    async function checkLiveIntegration() {
      await page.getByLabel('Menu',{exact:true}).click();
      await page.locator('#new-cassette').click();
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
      await page.locator('#song-files button').first().click();
      const editor=page.locator('#score-json');
      if (!await editor.isVisible()) await page.getByText('Edit song JSON',{exact:true}).click();
      await editor.fill(JSON.stringify({version:1,bpm:120,tracks:[{channel:0,program:0,
        notes:[{tick:0,duration:960,note:'C3'}]}]}));
      await page.locator('#score-apply').click();
      await page.locator('#score-play').click();
      await tab('pcm');
      await usePiano();
      await page.locator('#tracks').getByRole('button',{name:'CH1',exact:true}).click();
      await page.keyboard.down('a');
      await page.waitForFunction(()=>[48,60].every(key=>window.pcmVoices?.some(v=>v[1]===key)));
      const ids=await page.evaluate(()=>window.pcmVoices.map(v=>v[6]));
      await tab('controls');
      await page.locator('#track-volume').fill('87');
      await tab('code');
      await page.locator('#code').fill('const chip=await useSoundChip("mp2k");chip.setPan(CH1,21);');
      await page.locator('#run').click();
      await page.waitForFunction(()=>window.track1.pan===21 && window.track1.volume===87 &&
        document.querySelector('#status').textContent==='Done');
      await tab('sequencer');
      await page.locator('#score-pause').click();
      await page.waitForFunction(()=>document.querySelector('#score-pause').textContent==='Resume');
      const position=page.locator('#score-position');
      const paused=await position.textContent();
      await page.waitForTimeout(120);
      assert.equal(await position.textContent(),paused);
      await page.locator('#score-pause').click();
      await page.waitForFunction(before=>document.querySelector('#score-position').textContent!==before,paused);
      assert.deepEqual(await page.evaluate(()=>window.pcmVoices.map(v=>v[6])),ids);
      await page.locator('#score-stop').click();
      await page.waitForFunction(()=>window.pcmVoices?.length===1 && window.pcmVoices[0][1]===60);
      await page.keyboard.up('a');
      await page.waitForFunction(()=>window.pcmVoices.length===0);
      assert.deepEqual(errors,[]);
      console.log('Sequencer, keyboard and live Code share CH1 controls and preserve both voices across pause/resume.');
    }
    if (process.argv.includes('--live-integration')) {await checkLiveIntegration();return;}
    async function checkPatternCassette() {
      await page.getByLabel('Menu',{exact:true}).click();
      await page.locator('#new-cassette').click();
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
      await page.locator('#auto-apply').check();
      await page.locator('#song-files button').first().click();
      const editor=page.locator('#score-json');
      if (!await editor.isVisible()) await page.getByText('Edit song JSON',{exact:true}).click();
      const song={version:1,patterns:{hit:{tracks:[{channel:0,bank:1,program:5,
        changes:[{tick:0,control:'pan',value:28}],notes:[{tick:0,duration:4,note:'C3'}]}],endTick:10}},
        order:[{call:'hit',repeat:2}]};
      await editor.fill(JSON.stringify(song));
      await page.locator('#score-apply').click();
      await page.evaluate(async()=>{
        const chip=await useSoundChip('mp2k');
        chip.setPreset(CH1,'/demo-loop-bass.wav.json');
        chip.storeProgram(CH1,1,5);
      });
      await tab('code');
      const source='const chip=await useSoundChip("mp2k");chip.setReverb(0);await chip.playSong(chip.readSong("/songs/first-duet.json"));';
      await page.locator('#code').fill(source);
      async function bounce() {
        await page.evaluate(()=>window.pcm.forEach(side=>side.length=0));
        await page.locator('#run').click();
        await page.waitForFunction(()=>document.querySelector('#status').textContent==='Done' &&
          window.pcm[0].some(Boolean) && window.pcm.every(side=>!side.slice(-1024).some(Boolean)));
        return page.evaluate(()=>{
          const [a,b]=window.pcm;
          const audible=(_,i)=>a[i]!==0 || b[i]!==0;
          const start=a.findIndex(audible),end=a.findLastIndex(audible)+1;
          return [a.slice(start,end),b.slice(start,end)];
        });
      }
      const before=await bounce();
      await page.getByLabel('Menu',{exact:true}).click();
      const downloading=page.waitForEvent('download');
      await page.locator('#export-cassette').click();
      const zip=await fs.readFile(await (await downloading).path());
      async function upload(buffer) {
        await page.locator('#cassette-file').setInputFiles({name:'pattern.zip',mimeType:'application/zip',buffer});
      }
      const broken=await page.evaluate(async bytes=>{
        const {loadPlaygroundCassette,createPlaygroundCassetteZip}=await import('../playground/playground_cassette.js');
        const {metadata,files}=await loadPlaygroundCassette(Uint8Array.from(bytes));
        const entries=[...files].filter(([path])=>path!=='metadata.json' && !path.startsWith('songs/'))
          .map(([path,data])=>({path,type:'binary',data}));
        return [...createPlaygroundCassetteZip(entries,{metadata})];
      },[...zip]);
      await upload(Buffer.from(broken));
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent.includes('Missing selected song: first-duet.json'));
      assert.deepEqual(JSON.parse(await editor.inputValue()),song);
      await upload(zip);
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
      assert.equal(await page.locator('#code').inputValue(),source);
      assert.deepEqual(JSON.parse(await editor.inputValue()),song);
      assert.deepEqual(await bounce(),before);
      assert.deepEqual(errors,[]);
      console.log('Restored pattern, WAV program and Code reproduce '+before[0].length+' FIFO A/B sample pairs; missing song leaves project intact.');
    }
    if (process.argv.includes('--pattern-cassette')) {await checkPatternCassette();return;}
    if (process.argv.includes('--transport-parity')) {await checkTransportParity();return;}
    async function checkSongTemplates() {
      const add=page.locator('#new-song'),submit=page.locator('#song-form').getByRole('button',{name:'Add song'});
      const name=page.locator('#song-filename'),source=page.locator('#song-template');
      await tab('sequencer');
      await page.getByRole('button',{name:'New song…',exact:true}).click();
      assert.equal(await source.inputValue(),':track');
      await name.fill('empty-instructions.json');
      await submit.click();
      assert.equal(await page.locator('#command-source').inputValue(),'FINE');
      assert.ok(await page.locator('#score-effect').isHidden());
      assert.ok(await page.locator('#score-tracks').isHidden());
      await add.click();await page.locator('#song-cancel').click();
      await add.click();await submit.click();
      assert.equal(await page.locator('#score-select').inputValue(),'song-1.json');
      assert.deepEqual(JSON.parse(await page.locator('#score-json').inputValue()).tracks,[{channel:0,notes:[]}]);
      // Import an older project with its own bank 1 and an empty bank 7.
      await page.getByLabel('Menu',{exact:true}).click();
      const download=page.waitForEvent('download');await page.locator('#export-cassette').click();
      const exported=await fs.readFile(await (await download).path());
      const custom=await page.evaluate(async bytes=>{
        const {loadPlaygroundCassette,createPlaygroundCassetteZip}=await import('../playground/playground_cassette.js');
        const {metadata,files}=await loadPlaygroundCassette(Uint8Array.from(bytes));
        files.delete('songs/bank-switch-groove.json');
        const {voiceDescriptor,voiceAddress}=await import('./pcm-voice-files.mjs');
        metadata.mp2k.programs={};
        for (const [path,data] of files) if (path.startsWith('voices/') && path.endsWith('.voice.json')) {
          const number=Number(path.slice(7).split('.')[0]);
          const doc=JSON.parse(new TextDecoder().decode(data));
          metadata.mp2k.programs[voiceAddress(number).join('/')]=doc.sound ? {path:number===0?'':doc.name} : voiceDescriptor(doc,'reed.json');
          files.delete(path.replace(/\.json$/,'.dat'));
          files.delete(path);
        }
        metadata.mp2k.programs['1/0']={path:'demo-loop-bass.wav'};
        metadata.mp2k.programs['2/0']={path:'demo-kit.json'};
        metadata.mp2k.programs['3/0']={path:'demo-split.json'};
        delete metadata.mp2k.programs['7/0'];
        const entries=[...files].filter(([path])=>path!=='metadata.json').map(([path,data])=>({path,type:'binary',data}));
        return [...createPlaygroundCassetteZip(entries,{metadata})];
      },[...exported]);
      await page.locator('#cassette-file').setInputFiles({name:'custom.zip',mimeType:'application/zip',buffer:Buffer.from(custom)});
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
      const groove='bank-switch-groove.json';
      await add.click();await source.selectOption(groove);
      assert.equal(await name.inputValue(),groove);
      const expected=['Bank 1 · Program 0 — demo-loop-bass.wav','Bank 7 · Program 0 — Unassigned'];
      assert.deepEqual(await page.locator('#song-programs li').allTextContents(),expected);
      await name.fill('song-1.json');await submit.click();
      assert.ok(await page.locator('#song-dialog').isVisible());
      await name.fill(groove);await submit.click();
      assert.equal(await page.locator('#score-select').inputValue(),groove);
      assert.ok(await page.locator('#sequencer-panel').isVisible());
      assert.ok(JSON.parse(await page.locator('#score-json').inputValue()).patterns.pickup);
      await add.click();await source.selectOption(groove);
      assert.deepEqual(await page.locator('#song-programs li').allTextContents(),expected);
      assert.equal(await name.inputValue(),'bank-switch-groove-1.json');
      await page.keyboard.press('Escape');
      await page.reload();
      await page.waitForFunction(()=>document.querySelector('#score-select').value==='bank-switch-groove.json');
      await page.locator('button[data-panel=sequencer]:visible').click();
      const rows=page.locator('#score-programs span');
      assert.deepEqual(await rows.allTextContents(),expected);
      await page.locator('#event-pattern').selectOption('downbeat');
      const eventIndex=page.locator('#event-index'),voice=page.locator('#event-voice');
      await eventIndex.selectOption('0');
      assert.equal(await voice.textContent(),expected[0]);
      await eventIndex.selectOption('1');
      assert.equal(await voice.textContent(),expected[1]);
      await rows.nth(1).click();
      assert.ok(await page.locator('#sequencer-panel').isVisible());
      await page.locator('#score-programs button').nth(1).click();
      await page.locator('#synth-preset').selectOption('demo-metal-tick.wav');
      await tab('group');
      await page.locator('#voice-definitions').getByText('V896',{exact:true}).click();
      await page.locator('#store-program').click();
      await page.locator('button[data-panel=sequencer]:visible').click();
      assert.equal(await page.locator('#score-select').inputValue(),groove);
      assert.equal(await voice.textContent(),'Bank 7 · Program 0 — demo-metal-tick.wav');
      await eventIndex.selectOption('0');
      assert.equal(await voice.textContent(),expected[0]);
      await eventIndex.selectOption('');
      assert.ok(await voice.isHidden());
      await page.locator('#score-play').click();
      for (const name of ['demo-loop-bass.wav','demo-metal-tick.wav'])
        await page.waitForFunction(name=>[...document.querySelectorAll('#voices .voice.active b')].some(b=>b.textContent.includes(name)),name);
      await page.locator('#score-stop').click();
      // Two simultaneous tracks exercise the kit hole and both sides of the split.
      const keys=[[60,61,62],[59,60]];
      const tracks=keys.map((notes,channel)=>({channel,bank:channel+2,
        notes:notes.map(note=>({tick:0,duration:96,note}))}));
      await page.getByText('Edit song JSON',{exact:true}).click();
      await page.locator('#score-json').fill(JSON.stringify({version:1,tracks}));
      await page.locator('#score-apply').click();
      const tones=[
        ['C4 → PCM · demo-kick.wav · Play key 60','C#4 → Unassigned','D4 → PCM · demo-metal-tick.wav · Play key 60'],
        ['B3 → PCM · demo-bass.wav · Play key 59','C4 → PCM · demo-bell.wav · Play key 60']
      ];
      for (const [channel,labels] of tones.entries()) {
        await page.locator('#event-track').selectOption(String(channel));
        for (const [index,label] of labels.entries()) {
          await eventIndex.selectOption(String(index));
          assert.ok((await voice.textContent()).endsWith(label),await voice.textContent());
        }
      }
      await page.locator('#score-play').click();
      await page.waitForFunction(()=>{
        const voices=window.pcmVoices ?? [];
        return voices.length===4 && [['demo-kick.wav',60],['demo-metal-tick.wav',60],['demo-bass.wav',59],['demo-bell.wav',60]]
          .every(([name,key])=>voices.some(([wav,playKey])=>wav===name && playKey===key));
      });
      await page.locator('#score-stop').click();
      await add.click();await name.fill('bass-and-kit');await submit.click();
      const initial=page.locator('#event-initial-voice'),addTrack=page.locator('#event-add-track');
      const channel=page.locator('#event-track');
      await initial.selectOption({label:'Bank 1 · Program 0 — demo-loop-bass.wav'});
      await page.locator('#event-pitch').fill('C2');
      await page.locator('#event-apply').click();
      await addTrack.click();
      assert.equal(await channel.inputValue(),'1');
      await initial.selectOption({label:'Bank 2 · Program 0 — demo-kit.json'});
      await page.locator('#event-pitch').fill('D4');
      await page.locator('#event-apply').click();
      const edited=JSON.parse(await page.locator('#score-json').inputValue());
      assert.deepEqual(edited.tracks.map(t=>[t.channel,t.bank,t.program,t.notes[0].note]),[[0,1,0,'C2'],[1,2,0,'D4']]);
      async function playDuet() {
        await page.locator('#score-play').click();
        await page.waitForFunction(()=>window.pcmVoices?.some(([wav,key])=>wav==='demo-loop-bass.wav' && key===36) &&
          window.pcmVoices.some(([wav,key])=>wav==='demo-metal-tick.wav' && key===60));
        await page.locator('#score-stop').click();
      }
      await playDuet();
      if (await page.locator('#file-save').isEnabled()) await page.locator('#file-save').click();
      await page.getByLabel('Menu',{exact:true}).click();
      const duetDownload=page.waitForEvent('download');await page.locator('#export-cassette').click();
      const duetZip=await fs.readFile(await (await duetDownload).path());
      await page.getByLabel('Menu',{exact:true}).click();await page.locator('#new-cassette').click();
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
      await page.locator('#cassette-file').setInputFiles({name:'duet.zip',mimeType:'application/zip',buffer:duetZip});
      await page.waitForFunction(()=>document.querySelector('#score-select').value==='bass-and-kit.json');
      assert.deepEqual(JSON.parse(await page.locator('#score-json').inputValue()),edited);
      await playDuet();
      await page.locator('#arr-name').fill('Second');await page.locator('#arr-new').click();
      await page.locator('#event-pattern').selectOption('Second');
      for (let i=2;i<16;i++) await addTrack.click();
      assert.ok(await addTrack.isDisabled());
      await page.locator('#event-pattern').selectOption('Main');
      assert.equal(await channel.locator('option').count(),2);
      await add.click();await name.fill('voice-changes');await submit.click();
      await initial.selectOption('1/0');
      const type=page.locator('#event-kind'),tick=page.locator('#event-tick'),apply=page.locator('#event-apply');
      await type.selectOption('notes');
      for (const [at,pitch,length] of [[0,'C2',96],[24,'D4',12]]) {
        await eventIndex.selectOption('');
        await tick.fill(String(at));await page.locator('#event-pitch').fill(pitch);
        await page.locator('#event-duration').fill(String(length));await apply.click();
      }
      await type.selectOption('changes');
      await tick.fill('24');await page.locator('#event-control').selectOption('pan');
      await page.locator('#event-value').fill('80');await apply.click();
      await type.selectOption('voices');await tick.fill('24');
      await page.locator('#event-change-voice').selectOption('2/0');await apply.click();
      async function verifyChange(kit) {
        await type.selectOption('notes');await eventIndex.selectOption('0');
        assert.match(await voice.textContent(),/demo-loop-bass.wav/);
        await eventIndex.selectOption('1');
        assert.ok((await voice.textContent()).includes(kit?'demo-metal-tick.wav':'demo-loop-bass.wav'));
        await page.locator('#score-play').click();
        await page.waitForFunction(kit=>window.pcmVoices?.some(([wav,key])=>wav==='demo-loop-bass.wav' && key===36) &&
          window.pcmVoices.some(([wav,key])=>kit ? wav==='demo-metal-tick.wav' && key===60 : wav==='demo-loop-bass.wav' && key===62),kit);
        await page.locator('#score-stop').click();
      }
      await verifyChange(true);
      await type.selectOption('voices');await eventIndex.selectOption('0');
      await tick.fill('48');await apply.click();await verifyChange(false);
      await type.selectOption('voices');await eventIndex.selectOption('0');
      await page.locator('#event-delete').click();await verifyChange(false);
      assert.deepEqual(JSON.parse(await page.locator('#score-json').inputValue()).tracks[0].changes,
        [{tick:24,control:'pan',value:80}]);
      const tie=page.locator('#event-tie'),priority=page.locator('#event-priority');
      await eventIndex.selectOption('0');
      assert.ok(await tie.isDisabled());
      await page.locator('#event-duration').fill('24');await priority.fill('37');
      await page.locator('#event-velocity').fill('93');await apply.click();
      await page.locator('#event-duplicate').click();
      assert.equal(await tick.inputValue(),'24');
      assert.equal(await priority.inputValue(),'37');
      await tie.check();
      assert.ok(await priority.isDisabled());
      await apply.click();
      await tie.uncheck();await apply.click();
      assert.equal(JSON.parse(await page.locator('#score-json').inputValue()).tracks[0].notes[2].tie,undefined);
      await tie.check();await apply.click();
      await type.selectOption('voices');await tick.fill('24');
      await page.locator('#event-change-voice').selectOption('2/0');await apply.click();
      const tiedScore=JSON.parse(await page.locator('#score-json').inputValue());
      assert.deepEqual(tiedScore.tracks[0].notes[2],{tick:24,note:'C2',duration:24,tie:true});
      if (await page.locator('#file-save').isEnabled()) await page.locator('#file-save').click();
      await page.getByLabel('Menu',{exact:true}).click();
      const tiedDownload=page.waitForEvent('download');await page.locator('#export-cassette').click();
      const tiedZip=await fs.readFile(await (await tiedDownload).path());
      await page.getByLabel('Menu',{exact:true}).click();await page.locator('#new-cassette').click();
      await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
      await page.locator('#cassette-file').setInputFiles({name:'ties.zip',mimeType:'application/zip',buffer:tiedZip});
      await page.waitForFunction(()=>document.querySelector('#score-select').value==='voice-changes.json');
      assert.deepEqual(JSON.parse(await page.locator('#score-json').inputValue()),tiedScore);
      await page.locator('#score-play').click();
      const bassId=await page.waitForFunction(()=>window.pcmVoices?.find(([wav,key,,vel,pri])=>
        wav==='demo-loop-bass.wav' && key===36 && vel===93 && pri===37)?.[6]);
      await page.waitForFunction(id=>window.pcmVoices?.some(v=>v[6]===id && v[0]==='demo-loop-bass.wav') &&
        window.pcmVoices.some(([wav,key])=>wav==='demo-metal-tick.wav' && key===60),await bassId.jsonValue());
      await page.locator('#score-stop').click();
      assert.deepEqual(errors,[]);
      console.log('Blank song and factory groove copy, custom/missing programs, collision, cancel and reload passed.');
    }
    if (process.argv.includes('--song-templates')) {await checkSongTemplates();return;}
    if (process.argv.includes('--songs')) {await checkSongFiles();return;}
    async function usePiano() {
      const bar=await page.locator('#bottom-tabs').isVisible()?'#bottom-tabs':'#top-tabs';
      const previous=await page.locator(bar+' [aria-pressed=true]').getAttribute('data-panel');
      await tab('keyboard');
      await page.locator('#piano').click();
      await page.locator(bar+' [data-panel='+previous+']').click();
    }
    await page.waitForFunction(()=>!document.querySelector('#import').disabled);
    await tab('controls');
    await page.click('#new-voice');
    await page.locator('#add-voice-number').fill('1570');
    await page.getByRole('button',{name:'Add voice',exact:true}).click();
    await page.locator('#store-program').click();
    assert.equal(await page.locator('#group-status').textContent(),'Copied CH1 to V1570.');
    await tab('controls');
    assert.equal(await page.locator('#track-voice option:enabled').count(),8);
    await page.evaluate(async()=>{
      const chip=await useSoundChip('mp2k');
      chip.setPreset(CH3,'/presets/demo-loop-bass.wav.json');
      chip.storeProgram(CH3,12,40);
      chip.setProgram(CH4,12,40);
      chip.noteOn(CH4,48);
    });
    await page.waitForFunction(()=>window.pcmVoices?.some(([wav,key])=>wav==='demo-loop-bass.wav' && key===48));
    await page.evaluate(async()=>{
      const chip=await useSoundChip('mp2k');
      chip.setPreset(CH3,'/presets/demo-bell.wav.json');
      chip.storeProgram(CH3,12,40);
      chip.noteOn(CH4,62);
    });
    await page.waitForFunction(()=>window.pcmVoices?.some(([wav,key])=>wav==='demo-loop-bass.wav' && key===48) &&
      window.pcmVoices.some(([wav,key])=>wav==='demo-bell.wav' && key===62));
    await page.evaluate(async()=>{const chip=await useSoundChip('mp2k');chip.noteOff(CH4);});
    const sequenceVoices=await page.evaluate(async()=>{
      const chip=await useSoundChip('mp2k');
      chip.setPreset(CH2,'/presets/demo-bass.wav.json');
      chip.storeProgram(CH2,12,35);
      chip.setProgram(CH2,0,1);
      const result=await chip.scheduleNotes([
        {frame:0,track:CH2,note:60,bank:12,program:35,inspect:true},
        {frame:1,track:CH2,note:64,inspect:true},
        {frame:8,track:CH2,note:60,off:true},{frame:8,track:CH2,note:64,off:true}
      ]);
      chip.setPreset(CH2,null);
      return result.map(event=>event.voice);
    });
    assert.ok(sequenceVoices[0]>0);
    assert.equal(sequenceVoices[1],0); // The next note still uses Square 1.
    await page.locator('#tracks').getByRole('button',{name:'CH1',exact:true}).click();
    await page.locator('#synth-preset').selectOption({label:'demo-kit.json'});
    await page.locator('#group-key').fill('61');
    assert.match(await page.locator('#group-tone').textContent(),/demo-kit.json · C#4 → Unassigned/);
    await page.locator('#group-key').fill('62');
    assert.match(await page.locator('#group-tone').textContent(),/D4 → PCM · demo-metal-tick.wav · Play key 60/);
    await page.locator('#synth-preset').selectOption({label:'pocket-relay.json'});
    for (const [key,type] of [[60,'PCM · demo-bass.wav'],[61,'Square 2'],[72,'Noise']]) {
      await page.locator('#group-key').fill(String(key));
      assert.ok((await page.locator('#group-tone').textContent()).endsWith(type+' · Play key '+key));
    }
    await page.locator('#tracks').getByRole('button',{name:'CH2',exact:true}).click();
    assert.equal(await page.locator('#group-key').inputValue(),'60');
    await page.locator('#tracks').getByRole('button',{name:'CH1',exact:true}).click();
    assert.equal(await page.locator('#group-key').inputValue(),'72');
    await usePiano();
    await page.keyboard.down('a');
    await page.waitForFunction(()=>document.querySelector('#group-key').value==='60' &&
      window.pcmVoices.some(([wav,key])=>wav==='demo-bass.wav' && key===60));
    await page.keyboard.up('a');
    assert.match(await page.locator('#group-tone').textContent(),/C4 → PCM · demo-bass.wav · Play key 60/);
    await page.locator('#synth-preset').selectOption({label:'reed.json'});
    await page.locator('#tracks').getByRole('button',{name:'AUTO',exact:true}).click();
    await tab('code');
    await checkCompiledScore();
    await page.locator('#example').selectOption('tempo-duet');
    await page.locator('#run').click();
    await page.waitForFunction(()=>window.pcmVoices?.some(([,key])=>key===48));
    await page.waitForFunction(()=>window.squareChannels?.[2]?.key===67);
    await page.waitForFunction(()=>window.squareChannels?.[1]?.key===60);
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Done');
    await page.locator('#song-replay').click(); // Replay after natural completion.
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Running');
    await page.locator('#song-pause').click();
    await page.waitForFunction(()=>document.querySelector('#song-pause').textContent==='Resume');
    await page.locator('#song-position').fill('40');
    await page.locator('#song-seek').click();
    await page.waitForFunction(()=>document.querySelector('#song-clock').textContent.startsWith('40 /'));
    await page.locator('#song-pause').click();
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Done');
    await page.locator('#example').selectOption('pattern-round');
    await page.locator('#run').click();
    for (let cycle=0;cycle<2;cycle++) {
      await page.waitForFunction(()=>window.squareChannels?.[2]?.key===67);
      await page.waitForFunction(()=>!window.squareChannels?.[2]);
    }
    await page.locator('#stop').click();
    await page.waitForFunction(()=>!window.pcmVoices.length && !window.squareChannels?.[2]);
    await page.evaluate(async()=>{
      const chip=await useSoundChip('mp2k');
      const done=chip.playSong({version:1,tracks:[],endTick:120});
      chip.pauseSong();chip.seekSong(12);chip.resumeSong();chip.replaySong();chip.stopSong();
      await done;
    });
    await page.locator('#example').selectOption('bgm-effect');
    await page.locator('#run').click();
    await page.waitForFunction(()=>window.squareChannels?.[2]?.track===16 && window.pcmVoices?.length>0);
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Done');
    await page.locator('#example').selectOption('bass');
    const autoApply=page.locator('#auto-apply');
    assert.ok(await autoApply.isChecked());
    await autoApply.uncheck();
    await tab('code');
    const editor=page.locator('#code');
    const originalScript=await editor.inputValue();
    await editor.fill('// unsaved script');
    await tab('pcm');
    await page.locator('#synth-preset').selectOption({label:'demo-bell.wav.json'});
    const root=page.locator('#root');
    const originalKey=await root.inputValue();
    await root.fill(String(Number(originalKey)+1));
    await root.dispatchEvent('change');
    assert.equal(await page.locator('#files-pane [data-dirty]').count(),2);
    await page.locator('#file-discard').click();
    assert.equal(await root.inputValue(),originalKey);
    assert.deepEqual(await page.locator('#files-pane [data-dirty]').allTextContents(),['bass.js']);
    async function storedKeys() {
      return page.evaluate(()=>new Promise(resolve=>{
        const open=indexedDB.open('tetorica-gba-mp2k-files',1);
        open.onsuccess=()=>{
          const db=open.result;
          const req=db.transaction('files').objectStore('files').getAllKeys();
          req.onsuccess=()=>{db.close();resolve(req.result);};
        };
      }));
    }
    const factorySongKeys=Object.keys((await import('../tetorica-gba-mp2k-synth/pcm-song-files.mjs')).factorySongs).sort().map(name=>':song:'+name);
    assert.deepEqual(await storedKeys(),[':draft::js:bass',...factorySongKeys]);
    await page.reload();
    await page.waitForFunction(()=>!document.querySelector('#export-cassette').disabled);
    assert.equal(await autoApply.isChecked(),false);
    await tab('code');
    assert.equal(await editor.inputValue(),'// unsaved script');
    await editor.focus();
    await editor.press('Control+s');
    assert.deepEqual(await page.locator('#files-pane [data-dirty]').allTextContents(),[]);
    await editor.fill(originalScript);
    await autoApply.check();
    assert.deepEqual(await storedKeys(),[':js:bass',...factorySongKeys]);
    await page.reload();
    await page.waitForFunction(()=>!document.querySelector('#export-cassette').disabled);
    assert.equal(await editor.inputValue(),originalScript);
    assert.ok(await autoApply.isChecked());
    await tab('code');
    const bassSource=await page.locator('#code').inputValue();
    await page.locator('#code').fill(`const chip=await useSoundChip('mp2k');
const {events,endFrame}=chip.compileSong({version:1,tracks:[],endTick:12});
await chip.scheduleNotes(events,endFrame);
return "Rest completed at update "+endFrame;`);
    await page.locator('#run').click();
    await page.waitForFunction(()=>document.querySelector('#allocation-result').textContent==='Rest completed at update 15');
    await page.locator('#code').fill(bassSource);
    await tab('keyboard');
    console.log('Auto apply, separate script and preset drafts, discard, reload and manual save pass.');
    assert.deepEqual(await page.locator('#top-tabs button').allTextContents(),['MP2K','SoundChip','Mixer','Setting']);
    assert.deepEqual(await page.locator('#bottom-tabs button').allTextContents(),['Keyboard','Code','Sequencer']);
    await tab('dmgapu');
    assert.deepEqual(await page.locator('#chip-tabs button').allTextContents(),['GBA Direct Sound','DMG APU']);
    assert.ok(await page.locator('#dmgapu-panel').isVisible());
    assert.ok(await page.locator('#track-panel').isHidden());
    await tab('setting');
    assert.ok(await page.locator('#voice-limit').isVisible());
    assert.ok(await page.locator('#track-panel').isHidden());
    await tab('mixer');
    assert.ok(await page.locator('#track-panel').isHidden());
    await page.locator('#mix-volume').fill('220');
    assert.equal(await page.locator('#mix-value').textContent(),'220%');
    await tab('pcm');
    await page.locator('#files-toggle').click();
    await page.locator('#synth-preset').selectOption({label:'demo-bell.wav.json'});
    await tab('psg');
    assert.equal(await page.locator('#psg-tabs [aria-selected=true]').textContent(),'Square 1');
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.squarePeak>0 && !window.pcmVoices.length);
    await page.keyboard.up('a');
    await page.locator('#assign-noise').click();
    await tab('pcm');
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.pcmVoices.some(([wav])=>wav==='demo-bell.wav'));
    await page.keyboard.up('a');
    assert.equal(await page.locator('#sample-name').textContent(),'Noise');
    await page.locator('#synth-preset').selectOption({label:'demo-bell.wav.json'});
    assert.equal(await page.locator('#sample-name').textContent(),'demo-bell.wav');
    await page.locator('#synth-preset').selectOption({label:'reed.json'});
    await page.locator('#files-toggle').click();
    assert.ok(await page.locator('#preset-files button[data-path="demo-bell.wav.json"]').isVisible());
    await page.locator('#instruments').getByRole('button',{name:'Bass'}).click();
    await page.locator('#positions').getByText('12th').click();
    await page.locator('#oct-up').click();
    await page.keyboard.down('1');
    await page.waitForFunction(()=>window.pcmVoices?.some(([,key])=>key===67));
    await page.locator('#key-pitch').fill('32');
    await page.waitForFunction(()=>window.ch1Bend===32);
    await page.locator('#key-pitch').dispatchEvent('pointerup');
    await page.waitForFunction(()=>window.ch1Bend===0);
    await page.locator('#key-mod').fill('64');
    await page.locator('#key-mod').fill('0');
    await page.keyboard.up('1');
    await usePiano();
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
    await tab('setting');await page.locator('#voice-limit').selectOption('4');
    await tab('pcm');await tab('keyboard');
    await page.locator('#tracks').getByRole('button',{name:'CH1',exact:true}).click();
    await page.locator('#key-velocity').fill('75');
    await page.locator('#key-priority').fill('40');
    for (const key of ['a','s','d','f']) await page.keyboard.down(key);
    await page.waitForFunction(()=>window.pcmVoices.length===4 && window.pcmVoices.every(v=>v[3]===75 && v[4]===40));
    await tab('controls');
    for (const [id,value] of [['volume',96],['pan',84],['bendRange',7],['bend',12],['keyShift',-3],['tune',16]])
      await page.locator('#track-'+id).fill(String(value));
    await page.waitForFunction(()=>window.track1.volume===96 && window.track1.pan===84 && window.track1.bendRange===7 && window.track1.bend===12 && window.track1.keyShift===-3 && window.track1.tune===16);
    await page.locator('#key-priority').fill('10');await page.keyboard.down('g');
    const priorityReports=await page.evaluate(()=>window.voiceReports);
    await page.waitForFunction(n=>window.voiceReports>n+2,priorityReports);
    assert.equal(await page.evaluate(()=>window.pcmVoices.some(v=>v[4]===10)),false);
    await page.keyboard.up('g');await page.locator('#key-priority').fill('80');await page.keyboard.down('g');
    await page.waitForFunction(()=>window.pcmVoices.length===4 && window.pcmVoices.some(v=>v[4]===80));
    await tab('lfo');
    await page.locator('#lfo-speed').fill('16');
    await page.locator('#lfo-depth').fill('8');
    await page.waitForFunction(()=>Number(document.querySelector('#lfo-phase').textContent)>0 &&
      Number(document.querySelector('#lfo-offset').textContent)!==0 &&
      Number(document.querySelector('#lfo-effective').textContent)===Number(document.querySelector('#lfo-offset').textContent)-3+16/64+12*7/64);
    await page.locator('#lfo-speed').fill('0');
    await page.waitForFunction(()=>Number(document.querySelector('#lfo-speed').value)===0);
    await page.locator('#tracks').getByRole('button',{name:'CH2',exact:true}).click();
    assert.equal(await page.locator('#track-bendRange').inputValue(),'2');
    await page.waitForFunction(()=>document.querySelector('#lfo-phase').textContent==='0' &&
      document.querySelector('#lfo-offset').textContent==='0');
    for (const key of ['a','s','d','f','g']) await page.keyboard.up(key);
    await page.waitForFunction(()=>window.pcmVoices.length===0);
    await page.reload(); // Start the FIFO comparison with a fresh reverb buffer.
    await page.waitForFunction(()=>!document.querySelector('#import').disabled);
    assert.equal(Number(await page.getByLabel('sustain',{exact:true}).inputValue()),sustain);
    await usePiano();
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
chip.setPreset(CH1,'/my-bell.wav.json');chip.setPan(CH1,42);
await chip.scheduleNotes([{frame:0,track:CH1,note:60},{frame:6,track:CH1,note:67},
  {frame:11,track:CH1,note:60,off:true},{frame:18,track:CH1,note:67,off:true}]);`;
    const openCode=()=>page.locator('button[data-panel=code]:visible').click();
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
    await tab('controls');
    await page.locator('#track-bendRange').fill('9');
    await page.locator('#track-keyShift').fill('4');
    await page.locator('#track-tune').fill('-24');
    await tab('controls');
    await page.locator('#echo-level').fill('18');
    await page.locator('#echo-frames').fill('5');
    await tab('setting');
    await page.locator('#output-rate').selectOption('304');
    assert.match(await page.locator('#fifo-timing').textContent(),/^304 samples\/update · 16.74 ms\/update · 18157 Hz$/);
    await page.locator('#voice-limit').selectOption('12');
    assert.equal(await page.locator('#voices .voice:not([hidden])').count(),12);
    await page.locator('#pcm-master').fill('9');
    await page.locator('#reverb-depth').fill('37');
    await tab('keyboard');
    await page.locator('#key-velocity').fill('99');
    await page.locator('#key-priority').fill('7');
    await openCode();
    await page.evaluate(async()=>{const chip=await useSoundChip('mp2k');chip.storeProgram(CH1,12,41);});
    const before=await render();
    assert.ok(before[0].length>18*304);assert.notDeepEqual(before[0],before[1]);
    await page.getByLabel('Menu',{exact:true}).click();
    const downloaded=page.waitForEvent('download');
    await page.locator('#export-cassette').click();
    const zip=await fs.readFile(await (await downloaded).path());
    const original=await page.evaluate(async bytes=>{
      const {loadPlaygroundCassette}=await import('../playground/playground_cassette.js');
      const archive=await loadPlaygroundCassette(Uint8Array.from(bytes));
      return {hasPreset:archive.files.has('presets/my-bell.wav.json'),wav:[...archive.files.get('files/my-bell.wav')],example:new TextDecoder().decode(archive.files.get('examples/split-bend.js'))};
    },[...zip]);
    assert.ok(original.hasPreset);
    assert.deepEqual(original.wav,wav);
    assert.match(original.example,/demo-pcm-wave-split/);
    await page.getByLabel('Menu',{exact:true}).click();
    await page.locator('#new-cassette').click();
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
    await usePiano();
    assert.equal(await page.getByRole('button',{name:'my-bell.wav',exact:true}).count(),0);
    assert.notEqual(await page.locator('#code').inputValue(),code);
    await page.locator('#cassette-file').setInputFiles({name:'test.zip',mimeType:'application/zip',buffer:zip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('#sample-name').textContent==='my-bell.wav');
    await page.evaluate(async()=>{
      const chip=await useSoundChip('mp2k');
      chip.setProgram(CH16,12,41);
      chip.setPreset(CH16,null);
    });
    for (const [selector,value] of Object.entries(fields)) assert.equal(await page.locator(selector).inputValue(),value);
    assert.equal(await page.locator('#loop').isChecked(),true);
    assert.equal(await page.locator('#code').inputValue(),code);
    assert.equal(await page.locator('#track-bendRange').inputValue(),'9');
    assert.equal(await page.locator('#output-rate').inputValue(),'304');
    assert.equal(await page.locator('#voice-limit').inputValue(),'12');
    assert.equal(await page.locator('#track-keyShift').inputValue(),'4');
    assert.equal(await page.locator('#track-tune').inputValue(),'-24');
    for (const [id,value] of Object.entries({'pcm-master':9,'reverb-depth':37,'echo-level':18,'echo-frames':5}))
      assert.equal(await page.locator('#'+id).inputValue(),String(value));
    assert.equal(await page.locator('#track-pan').inputValue(),'42');
    assert.equal(await page.locator('#key-velocity').inputValue(),'99');
    assert.equal(await page.locator('#key-priority').inputValue(),'7');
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
    await tab('setting');
    await page.locator('#output-rate').selectOption('224');
    await page.locator('#voice-limit').selectOption('8');
    await page.locator('#pcm-master').fill('15');
    await page.locator('#reverb-depth').fill('0');
    await tab('controls');
    await page.locator('#echo-level').fill('0');
    await page.locator('#echo-frames').fill('0');
    await tab('controls');
    await page.locator('#track-keyShift').fill('0');
    await page.locator('#track-tune').fill('0');
    await openCode();
    console.log('Cassette round trip: WAV, settings, Code and '+after[0].length+' stereo sample pairs match through release.');
    const sampleName='私の ベル "A".wav';
    await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:new URL(page.url()).origin});
    // Opposite polarities make moving the loop audible and measurable from either FIFO.
    const loopWav=Buffer.from(wav);
    const midpoint=44+Math.floor((loopWav.length-44)/2);
    loopWav.fill(200,44,midpoint);
    loopWav.fill(56,midpoint);
    await page.locator('#import').setInputFiles({name:sampleName,mimeType:'audio/wav',buffer:loopWav});
    await page.waitForFunction(name=>document.querySelector('#sample-name').textContent===name,sampleName);
    await page.locator('#root').fill('62');await page.locator('#root').press('Tab');
    await page.locator('#copy-preset-js').click();
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Preset JavaScript copied.');
    const snippet=await page.evaluate(()=>navigator.clipboard.readText());
    assert.ok(snippet.includes(JSON.stringify('/presets/'+sampleName+'.json')));
    assert.ok(snippet.includes('pcm.noteOn(CH1, 62)'));
    await page.getByRole('button',{name:'reed.json',exact:true}).click();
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
    await page.locator('#wave').scrollIntoViewIfNeeded();
    await page.locator('#wave').scrollIntoViewIfNeeded();
    const waveBox=await page.locator('#wave').boundingBox();
    const waveY=waveBox.y+waveBox.height/2;
    await page.mouse.move(waveBox.x+waveBox.width-2,waveY);
    await page.mouse.down();
    await page.mouse.move(waveBox.x+waveBox.width*0.42,waveY,{steps:8});
    // Before pointer-up the current note is already confined to the positive half.
    await page.waitForFunction(()=>parseFloat(document.querySelector('#playhead').style.left)<=43 &&
      window.pcm.every(ch=>ch.slice(-224).every(v=>v>0)));
    await page.mouse.up();
    const loud=await page.evaluate(()=>window.pcm.map(ch=>ch.at(-1)));
    await tab('adsr');
    await page.getByLabel('sustain',{exact:true}).fill('80');
    await page.getByLabel('sustain',{exact:true}).press('Tab');
    await page.waitForFunction(peak=>document.querySelector('#envelope-meter').value===80 &&
      window.pcm.every((ch,i)=>ch.slice(-224).every(v=>v>0 && v<peak[i])),loud);
    const heldLevels=await page.evaluate(()=>window.pcm.map(ch=>ch.at(-1)));
    await tab('pcm');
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
    await page.waitForFunction(levels=>document.querySelector('#envelope-meter').value===80 &&
      window.pcm.every((ch,i)=>ch.slice(-224).every(v=>v===levels[i])),heldLevels);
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
      p.setPreset(CH7,"/demo-bell.wav.json");p.setPan(CH7,17);p.setKeyShift(CH7,-1);p.setTune(CH7,8);p.setPseudoEcho(CH7,21,3);p.setPcmMaster(11);p.setReverb(7);
      await p.scheduleNotes([{frame:0,track:CH7,note:60},{frame:20,track:CH7,note:60,off:true}]);`);
    await page.locator('#run').click();
    await page.waitForFunction(()=>document.querySelector('#track-name').textContent==='CH7' &&
      document.querySelector('#sample-name').textContent==='demo-bell.wav');
    assert.equal(await page.locator('#track-pan').inputValue(),'17');
    assert.equal(await page.locator('#track-keyShift').inputValue(),'-1');
    assert.equal(await page.locator('#track-tune').inputValue(),'8');
    for (const [id,value] of Object.entries({'pcm-master':11,'reverb-depth':7,'echo-level':21,'echo-frames':3}))
      assert.equal(await page.locator('#'+id).inputValue(),String(value));
    await tab('controls');
    await page.locator('#track-keyShift').fill('0');
    await page.locator('#track-tune').fill('0');
    await page.locator('#code-mode').click();
    assert.ok(await page.locator('#track-panel').isHidden());
    assert.equal(await page.locator('#code-panel h2').count(),0);
    const runBox=await page.locator('#run').boundingBox(),editorBox=await editor.boundingBox();
    assert.ok(runBox.height===24 && runBox.y+runBox.height<=editorBox.y);
    assert.deepEqual(await page.locator('#top-tabs button').allTextContents(),['Code','Sequencer','MP2K','SoundChip','Mixer','Setting','Keyboard']);
    await tab('direct');
    assert.ok(await page.locator('#direct-panel').isVisible());
    assert.ok(await page.locator('#track-panel').isHidden());
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.fifoPeak>0);
    await page.waitForFunction(()=>{
      const canvas=document.querySelector('#fifo-a');
      const pixels=canvas.getContext('2d').getImageData(0,1,canvas.width,1).data;
      const grid=[];
      for (let x=0;x<canvas.width;x++) if (pixels[x*4]===100 && pixels[x*4+3]===255) grid.push(x);
      return grid.some((x,i)=>i>0 && x-grid[i-1]===112); // 224 native samples at two samples/pixel
    });
    await page.keyboard.up('a');
    await tab('mapping');
    assert.match(await page.locator('#assignments button').nth(4).textContent(),/demo-loop-bass.wav/);
    await page.locator('#group-psg').click();
    await page.locator('#assign-square').click();
    await tab('adsr');
    assert.equal(await page.locator('#sq-sustain').inputValue(),'15');
    for (const [field,value] of Object.entries({attack:1,decay:2,sustain:5,release:3}))
      await page.locator('#sq-'+field).fill(String(value));
    await tab('psg');
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.squarePeak>0);
    await tab('dmgapu');
    await page.waitForFunction(()=>document.querySelector('#apu-voices tbody tr[data-active]'));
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
    await tab('mapping');
    await page.locator('#group-psg').click();
    await page.locator('#assign-square2').click();
    await tab('psg');
    assert.equal(await page.locator('#psg-name').textContent(),'Square 2');
    assert.ok(await page.locator('#square-sweep').isHidden());
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.squarePeak>0);
    await page.keyboard.up('a');
    await page.waitForFunction(()=>window.squarePeak===0 && document.querySelector('#square-state').textContent==='Idle');
    await tab('mapping');
    await page.locator('#group-psg').click();
    await page.locator('#assign-wave').click();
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
    await waveCanvas.scrollIntoViewIfNeeded();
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
    await tab('mapping');
    await page.locator('#group-psg').click();
    await page.locator('#assign-noise').click();
    await tab('psg');
    await page.locator('#noise-7').click();
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.squarePeak>0 && document.querySelector('#square-state').textContent.includes('NR43'));
    await page.keyboard.up('a');
    await tab('mapping');
    await page.locator('#group-pcm').click();
    assert.equal(await page.locator('#sample-name').textContent(),'demo-bell.wav');
    await page.locator('#example-files').evaluate(node=>{node.closest('details').open=true;});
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
    await tab('mapping');
    await page.locator('#group-psg').click();
    await page.locator('#assign-wave').click();
    await tab('psg');
    await page.locator('#wave-triangle').click();
    await page.locator('#split-lower').selectOption('demo-bass.wav');
    await page.locator('#create-wave-split').click();
    assert.equal(await page.locator('#mp2k-detail-tabs [data-panel=mapping]').getAttribute('aria-pressed'),'true');
    assert.ok(await page.locator('#split-editor').isVisible());
    assert.match(await page.locator('#split-editor').textContent(),/B3 · demo-bass.wav[\s\S]*C4[\s\S]*PSG Wave/);
    await tab('keyboard');
    await page.locator('#key-base').selectOption('48');
    await page.keyboard.down('j');
    await page.keyboard.down('k');
    await page.waitForFunction(()=>window.soundingWave?.[15]===15 && window.pcm[0].slice(-224).some(Boolean));
    await tab('pcm');
    assert.match(await page.locator('#kit-wave-target').textContent(),/B3 · \/demo-bass.wav.json/);
    await page.locator('#playhead').waitFor({state:'visible'});
    await page.keyboard.up('j');
    await page.waitForFunction(()=>window.soundingWave?.[15]===15 && !window.pcm[0].slice(-448).some(Boolean));
    await tab('mapping');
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
    await tab('mapping');
    await page.locator('#split-ranges button').nth(0).click();
    await page.locator('#split-sound').selectOption('demo-loop-bass.wav.json');
    await page.locator('#split-ranges button').nth(1).click();
    await page.locator('#split-wave').scrollIntoViewIfNeeded();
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
    await tab('mapping');
    await page.locator('#split-ranges button').nth(0).click();
    await setRangeRelease(0);
    assert.match(await page.locator('#split-env-target').textContent(),/demo-loop-bass.wav.json/);
    assert.equal(await releaseField.getAttribute('max'),'255');
    await tab('mapping');
    const editReport=await page.evaluate(()=>window.voiceReports);
    await page.waitForFunction(n=>window.voiceReports>=n+4,editReport);
    assert.ok(await page.evaluate(()=>window.soundingWave?.[15]===15 && window.pcmVoices.some(([wav,key])=>wav==='demo-bass.wav' && key===61)));
    await page.keyboard.up('w');
    await page.keyboard.up('s');
    await page.waitForFunction(()=>!window.soundingWave);
    await page.keyboard.down('w');
    await page.keyboard.down('s');
    await page.waitForFunction(()=>window.soundingWave?.[0]===15 && window.soundingWave[31]===0 && window.pcmVoices.some(([wav,key])=>wav==='demo-loop-bass.wav' && key===61));
    await tab('pcm');
    await page.locator('#end').fill('4096');
    await page.locator('#end').press('Tab');
    await page.waitForFunction(()=>{
      const marker=document.querySelector('#playhead');
      const position=parseFloat(marker.style.left)*Number(document.querySelector('#end').max)/100;
      return !marker.hidden && position>=2048 && position<4096 && window.soundingWave?.[0]===15;
    });
    await tab('mapping');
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
    await tab('mapping');
    assert.equal(await page.locator('#split-note').textContent(),'D4');
    await page.locator('#split-ranges button').first().click();
    await tab('pcm');
    assert.equal(await page.locator('#end').inputValue(),'4096');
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
    await tab('mapping');
    await page.locator('#split-ranges button').nth(1).click();
    const upperSound=page.locator('#split-sound');
    await upperSound.selectOption('demo-loop-bass.wav.json');
    const expectSplitNotes=upper=>page.waitForFunction(wav=>
      window.pcmVoices.some(([name,key])=>name==='demo-loop-bass.wav' && key===61) &&
      window.pcmVoices.some(([name,key])=>name===wav && key===62),upper);
    await tab('keyboard');
    await page.keyboard.down('w');
    await tab('pcm');
    await page.waitForFunction(()=>window.pcmVoices.some(([wav,key])=>wav==='demo-loop-bass.wav' && key===61));
    const lowerOnly=await page.evaluate(()=>window.voiceReports);
    await page.waitForFunction(n=>window.voiceReports>=n+6,lowerOnly);
    assert.ok(await page.locator('#playhead').isHidden());
    await page.keyboard.down('s');
    await page.locator('#playhead').waitFor({state:'visible'});
    await expectSplitNotes('demo-loop-bass.wav');
    await tab('mapping');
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
    await tab('mapping');
    await page.getByLabel('Menu',{exact:true}).click();
    const pcmDownload=page.waitForEvent('download');
    await page.locator('#export-cassette').click();
    const pcmZip=await fs.readFile(await (await pcmDownload).path());
    await upperSound.selectOption('wave');
    await page.locator('#cassette-file').setInputFiles({name:'pcm-split.zip',mimeType:'application/zip',buffer:pcmZip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    await tab('mapping');
    await page.locator('#split-ranges button').nth(1).click();
    assert.equal(await upperSound.inputValue(),'demo-bass.wav.json');
    assert.equal(await page.locator('#split-note').textContent(),'D4');
    await tab('keyboard');
    await page.keyboard.down('w');
    await page.keyboard.down('s');
    await expectSplitNotes('demo-bass.wav');
    await page.keyboard.up('s');
    await page.keyboard.up('w');
    await tab('mapping');
    await upperSound.selectOption('wave');
    await tab('adsr');
    assert.equal(await releaseField.inputValue(),'7');
    await tab('keyboard');
    await page.keyboard.down('s');
    await page.waitForFunction(()=>window.soundingWave?.[0]===15 && window.soundingWave[31]===0);
    await page.keyboard.up('s');
    console.log('PCM split retains held notes, WAV assignments, split point and alternate Wave across cassette restore.');
    await tab('mapping');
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
    await tab('mapping');
    await createFromGroup('bass and wave','wave');
    await playDirectSplit(true);
    await page.locator('#cassette-file').setInputFiles({name:'direct.zip',mimeType:'application/zip',buffer:directZip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    assert.equal(await page.locator('#files button[aria-pressed=true]').first().textContent(),'two WAVs.json');
    await playDirectSplit(false);
    console.log('Created PCM/PCM and PCM/Wave splits from Voice Group and replayed the restored cassette.');
    await tab('mapping');
    await createFromGroup('bass and pulse','square1');
    await page.locator('#split-ranges button').nth(1).click();
    await page.locator('#split-duty').selectOption('1');
    await page.locator('#split-sweep-period').fill('1');
    await page.locator('#split-sweep-down').check();
    await page.locator('#split-sweep-shift').fill('3');
    await page.locator('#split-sweep-shift').press('Tab');
    await setRangeRelease(2);
    await tab('mapping');
    await page.getByLabel('Menu',{exact:true}).click();
    const pulseDownload=page.waitForEvent('download');
    await page.locator('#export-cassette').click();
    const pulseZip=await fs.readFile(await (await pulseDownload).path());
    const playSquareSplit=async square=>{
      await tab('keyboard');
      await page.keyboard.down('w');
      await page.keyboard.down('s');
      await page.waitForFunction(ch=>window.squareChannels?.[ch]?.key===62 &&
        window.squareChannels[ch].duty===1 && window.pcmVoices.some(([wav,key])=>wav==='demo-loop-bass.wav' && key===61),square);
      await page.keyboard.up('s');
      await page.keyboard.up('w');
    };
    await upperSound.selectOption('square2');
    assert.ok(await page.locator('#split-sweep-field').isHidden());
    await playSquareSplit(2);
    await page.locator('#cassette-file').setInputFiles({name:'pulse.zip',mimeType:'application/zip',buffer:pulseZip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    await tab('mapping');
    await page.locator('#split-ranges button').nth(1).click();
    assert.equal(await upperSound.inputValue(),'square1');
    assert.equal(await page.locator('#split-sweep-period').inputValue(),'1');
    assert.ok(await page.locator('#split-sweep-down').isChecked());
    assert.equal(await page.locator('#split-sweep-shift').inputValue(),'3');
    await tab('adsr');
    assert.equal(await releaseField.inputValue(),'2');
    await playSquareSplit(1);
    console.log('Square split duty, envelope and sweep survive cassette restore and replay.');
    await tab('mapping');
    await createFromGroup('bass and noise','noise');
    const upperRange=page.locator('#split-ranges button').nth(1);
    await upperRange.click();
    assert.match(await upperRange.textContent(),/Noise · 15-bit/);
    await page.locator('#split-width-7').click();
    await setRangeRelease(3);
    await tab('mapping');
    await page.getByLabel('Menu',{exact:true}).click();
    const noiseDownload=page.waitForEvent('download');
    await page.locator('#export-cassette').click();
    const noiseZip=await fs.readFile(await (await noiseDownload).path());
    await upperSound.selectOption('wave');
    await page.locator('#cassette-file').setInputFiles({name:'noise.zip',mimeType:'application/zip',buffer:noiseZip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    await tab('mapping');
    await upperRange.click();
    assert.equal(await upperSound.inputValue(),'noise');
    assert.equal(await page.locator('#split-width-7').getAttribute('aria-pressed'),'true');
    await tab('adsr');
    assert.equal(await releaseField.inputValue(),'3');
    await tab('keyboard');
    await page.keyboard.down('w');
    await page.keyboard.down('s');
    await page.waitForFunction(()=>window.kitNoise===8 && window.squarePeak>0 &&
      window.pcmVoices.some(([wav,key])=>wav==='demo-loop-bass.wav' && key===61));
    await page.keyboard.up('s');
    await page.keyboard.up('w');
    await tab('mapping');
    console.log('Restored split Noise width and ADSR play over the held PCM key.');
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
    await tab('mapping');
    await regions.nth(2).click();
    await upperSound.selectOption('wave');
    await page.locator('#cassette-file').setInputFiles({name:'three.zip',mimeType:'application/zip',buffer:threeZip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    assert.equal(await regions.count(),3);
    assert.equal(await page.locator('#track-name').textContent(),splitTrack);
    await playThree();
    console.log('Three restored ranges route B3, C4, B4 and C5 to PCM, Wave, Wave and PCM.');
    await page.keyboard.down('k');
    const heldHigh=()=>page.waitForFunction(()=>window.pcmVoices.some(([wav,key])=>wav==='demo-bass.wav' && key===72));
    await heldHigh();
    await tab('mapping');
    await regions.nth(1).click();
    await page.locator('#split-merge').click();
    assert.equal(await page.locator('#merge-neighbor option').count(),2);
    assert.equal(await page.locator('#merge-result').textContent(),'C-1–B4 · PSG Wave');
    await page.locator('#merge-neighbor').selectOption('72');
    assert.equal(await page.locator('#merge-result').textContent(),'C4–G9 · PSG Wave');
    await page.locator('#merge-cancel').click();
    assert.equal(await regions.count(),3);
    await page.locator('#split-merge').click();
    await page.locator('#merge-neighbor').selectOption('72');
    const mergeButton=page.getByRole('dialog').getByRole('button',{name:'Merge',exact:true});
    await mergeButton.click();
    assert.equal(await regions.count(),2);
    assert.equal(await regions.nth(1).textContent(),'C4–G9 · PSG Wave');
    const mergedReport=await page.evaluate(()=>window.voiceReports);
    await page.waitForFunction(n=>window.voiceReports>=n+4,mergedReport);
    await heldHigh();
    await page.keyboard.up('k');
    await tab('keyboard');
    await page.keyboard.down('k');
    await page.waitForFunction(()=>window.waveKey===72);
    await page.keyboard.up('k');
    await tab('mapping');
    await page.locator('#split-merge').click();
    await mergeButton.click();
    assert.equal(await regions.count(),1);
    assert.equal(await regions.first().textContent(),'C-1–G9 · PSG Wave');
    assert.ok(await page.locator('#split-merge').isDisabled());
    for (const wav of ['demo-bass.wav','demo-loop-bass.wav']) {
      assert.equal(await page.locator('#files button[data-path="'+wav+'"]').count(),1);
      assert.equal(await page.locator('#files button[data-path="'+wav+'.json"]').count(),1);
    }
    await tab('keyboard');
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
    await tab('mapping');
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
    await setRangeRelease(3);
    assert.match(await page.locator('#split-env-target').textContent(),/F4 · Noise/);
    await tab('mapping');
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
    await usePiano();
    await page.locator('#cassette-file').setInputFiles({name:'kit.zip',mimeType:'application/zip',buffer:kitZip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    await tab('mapping');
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
    await tab('adsr');
    assert.equal(await releaseField.inputValue(),'3');
    await tab('mapping');
    await page.keyboard.down('f');
    await page.waitForFunction(()=>window.kitNoise===0x2d);
    await page.keyboard.up('f');
    await page.waitForFunction(()=>window.noiseStage==='release');
    await page.getByRole('button',{name:'D4 · Noise',exact:true}).click();
    await tab('adsr');
    assert.equal(await releaseField.inputValue(),'1');
    await tab('mapping');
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
    await page.locator('#kit-add summary').click();
    await page.locator('#kit-free-key').selectOption('64');
    await page.locator('#kit-sound').selectOption('square1');
    await page.locator('#kit-add-confirm').click();
    await page.locator('#kit-key-up').click();
    await page.locator('#split-duty').selectOption('1');
    await page.locator('#split-sweep-shift').fill('2');
    await page.locator('#split-sweep-shift').press('Tab');
    await setRangeRelease(3);
    await tab('mapping');
    await page.locator('#kit-add summary').click();
    await page.locator('#kit-free-key').selectOption('65');
    await page.locator('#kit-sound').selectOption('wave');
    await page.locator('#kit-add-confirm').click();
    await page.locator('#kit-key-down').click();
    await page.locator('#split-wave').click({position:{x:2,y:2}});
    await setRangeRelease(2);
    await tab('mapping');
    await page.locator('#kit-add summary').click();
    await page.locator('#kit-free-key').selectOption('67');
    await page.locator('#kit-sound').selectOption('square2');
    await page.locator('#kit-add-confirm').click();
    await page.locator('#kit-key-down').click();
    await page.locator('#split-duty').selectOption('3');
    assert.ok(await page.locator('#split-sweep-field').isHidden());
    await setRangeRelease(1);
    // Hold the second voice past the first drum's release tail.
    const drumSustain=page.getByLabel('sustain',{exact:true});
    await drumSustain.fill('15');
    await drumSustain.press('Tab');
    await tab('mapping');
    await page.getByLabel('Menu',{exact:true}).click();
    const studioDownload=page.waitForEvent('download');
    await page.locator('#export-cassette').click();
    const studioZip=await fs.readFile(await (await studioDownload).path());
    await page.getByLabel('Menu',{exact:true}).click();
    await page.locator('#new-cassette').click();
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
    await usePiano();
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
    await tab('mapping');
    await page.getByRole('button',{name:'E4 · Square 1',exact:true}).click();
    assert.equal(await page.locator('#kit-play-key').textContent(),'61 (C#4)');
    assert.equal(await page.locator('#split-sweep-shift').inputValue(),'2');
    assert.ok(await page.locator('#split-sweep-down').isChecked());
    await tab('adsr');
    assert.equal(await releaseField.inputValue(),'3');
    await tab('keyboard');
    await page.keyboard.down('d');
    await page.waitForFunction(()=>window.squareChannels?.[1]?.key===64 && window.squareChannels[1].duty===1 && window.squarePeak>0);
    await page.keyboard.up('d');
    await page.waitForFunction(()=>!window.squareChannels[1]);
    await tab('mapping');
    await page.getByRole('button',{name:'F4 · PSG Wave',exact:true}).click();
    assert.equal(await page.locator('#kit-play-key').textContent(),'59 (B3)');
    await tab('adsr');
    assert.equal(await releaseField.inputValue(),'2');
    await tab('keyboard');
    await page.keyboard.down('f');
    await page.waitForFunction(()=>window.waveKey===65 && window.soundingWave?.[0]===15 && window.squarePeak>0);
    await page.keyboard.up('f');
    await page.waitForFunction(()=>!window.soundingWave);
    await tab('mapping');
    await page.getByRole('button',{name:'G4 · Square 2',exact:true}).click();
    assert.equal(await page.locator('#kit-play-key').textContent(),'66 (F#4)');
    assert.equal(await page.locator('#split-duty').inputValue(),'3');
    await tab('adsr');
    assert.equal(await releaseField.inputValue(),'1');
    await tab('keyboard');
    await page.keyboard.down('d');
    await page.keyboard.down('g');
    await page.waitForFunction(()=>window.squareChannels[1]?.key===64 && window.squareChannels[2]?.key===67);
    await page.keyboard.up('d');
    await page.waitForFunction(()=>!window.squareChannels[1] && window.squareChannels[2]?.duty===3);
    await page.keyboard.up('g');
    await page.waitForFunction(()=>!window.squareChannels[2]);
    console.log('Restored Square 2 drum plays independently of Square 1 on the same track.');
    console.log('Restored a drawn drum Wave, play key and envelope and played it from F4.');
    console.log('Restored PCM, Noise and editable Square 1 drum with mapped play key, duty, sweep and release.');
    if (await page.locator('#files-pane').isHidden()) await page.locator('#files-toggle').click();
    await page.locator('summary').filter({hasText:'examples/'}).click();
    await page.getByRole('button',{name:'split-bend.js',exact:true}).click();
    assert.equal(await page.locator('#example').inputValue(),'split-bend');
    await page.locator('#run').click();
    await page.waitForFunction(()=>window.ch1Bend===32 && window.pcmVoices.some(([wav,key])=>wav==='demo-bass.wav' && key===59));
    await page.waitForFunction(()=>window.ch1Bend===0 && window.waveKey===60 && window.squarePeak>0);
    await page.waitForFunction(()=>window.ch1Bend===-32 && window.waveKey===60 && window.squarePeak>0);
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Done' && window.ch1Bend===0 && !window.soundingWave);
    console.log('Files split-bend.js plays bent PCM, direct Wave and bent Wave on CH1.');
    await page.getByRole('button',{name:'split-release.js',exact:true}).click();
    await page.evaluate(()=>{window.heardOverlap=false;});
    await page.locator('#run').click();
    await page.waitForFunction(()=>window.heardOverlap);
    await page.waitForFunction(()=>window.waveKey===60 && window.waveStage==='release');
    await page.waitForFunction(()=>window.waveKey===64 && window.squarePeak>0);
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Done');
    const releaseCode=await page.locator('#code').inputValue();
    await page.locator('#code').fill(releaseCode.replace('gap = 0.08','gap = 0.18'));
    await page.getByRole('button',{name:'Apply',exact:true}).click();
    await page.waitForFunction(()=>window.waveKey===64 && window.squarePeak>0);
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='Done');
    console.log('Release comparison overlaps PCM voices, retriggers Wave and replays the edited gap.');
    await tab('mapping');
    await choose('CH1');
    await page.getByRole('button',{name:'pocket-relay.js',exact:true}).click();
    await page.locator('#run').click();
    const bassAt=key=>page.waitForFunction(k=>window.pcmVoices.some(([wav,n])=>wav==='demo-bass.wav' && n===k),key);
    await bassAt(48);
    await page.waitForFunction(()=>window.squareChannels?.[2]?.key===67 && window.kitNoise===0x14);
    await bassAt(45); // Third bar.
    await bassAt(48); // Bass and noise break, fifth bar.
    await page.waitForFunction(()=>!window.squareChannels[2] && window.kitNoise===0);
    await bassAt(41); // Seventh bar.
    await bassAt(43);
    await bassAt(48); // The eight bars repeat.
    await page.locator('#stop').click();
    await page.waitForFunction(()=>!window.pcmVoices.length && !window.squareChannels[2] && window.kitNoise===undefined);
    await tab('keyboard');
    await page.locator('#key-base').selectOption('60');
    for (const key of ['a','d','k']) await page.keyboard.down(key);
    await page.waitForFunction(()=>window.squareChannels[2]?.key===64 && window.kitNoise===0x14 &&
      window.pcmVoices.some(([wav,key])=>wav==='demo-bass.wav' && key===60));
    for (const key of ['k','d','a']) await page.keyboard.up(key);
    console.log('Pocket Relay loops eight bars, stops, and plays all three ranges from the keyboard.');
    await page.getByLabel('Menu',{exact:true}).click();
    await page.locator('#new-cassette').click();
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
    await usePiano();
    await tab('mapping');
    if (await page.locator('#files-pane').isHidden()) await page.locator('#files-toggle').click();
    await page.getByRole('button',{name:'demo-kit.json',exact:true}).click();
    const useWavPan=page.locator('#kit-use-wav-pan'),kitPan=page.locator('#kit-pan');
    for (const [input,edge] of [[60,'Home'],[62,'End']]) {
      await page.locator('#kit-keys [data-key="'+input+'"]').click();
      await page.locator('#kit-wav').selectOption('demo-metal-tick.wav.json');
      assert.ok(await useWavPan.isChecked());
      assert.ok(await kitPan.isDisabled());
      assert.equal(await kitPan.inputValue(),'84');
      await useWavPan.uncheck();
      await kitPan.press(edge);
      if (input===60) {
        await useWavPan.check();
        assert.equal(await kitPan.inputValue(),'84');
        await useWavPan.uncheck();
        await kitPan.press(edge);
      }
    }
    await page.locator('#kit-keys [data-key="60"]').click();
    await tab('pcm');
    assert.match(await page.locator('#kit-wave-target').textContent(),/C4 .*demo-metal-tick.wav.json/);
    assert.equal(await page.locator('#sample-name').textContent(),'demo-kit.json');
    await page.locator('#loop').check();
    await page.locator('#start').fill('32');
    await page.locator('#start').press('Tab');
    await page.locator('#end').fill('512');
    await page.locator('#end').press('Tab');
    await tab('mapping');
    await page.locator('#kit-keys [data-key="62"]').click();
    await tab('pcm');
    assert.equal(await page.locator('#start').inputValue(),'32');
    assert.equal(await page.locator('#end').inputValue(),'512');
    await page.getByRole('button',{name:'demo-kit.json',exact:true}).focus();
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.pcmVoices.some(([wav])=>wav==='demo-metal-tick.wav'));
    assert.ok(await page.locator('#playhead').isHidden());
    await page.keyboard.down('s');
    await page.locator('#playhead').waitFor({state:'visible'});
    await page.locator('#wave').scrollIntoViewIfNeeded();
    await page.locator('#wave').scrollIntoViewIfNeeded();
    const drumWave=await page.locator('#wave').boundingBox();
    const sampleCount=Number(await page.locator('#end').getAttribute('max'));
    const atSample=n=>drumWave.x+n/sampleCount*drumWave.width;
    const middle=drumWave.y+drumWave.height/2;
    await page.mouse.move(atSample(512),middle);
    await page.mouse.down();
    await page.mouse.move(atSample(256),middle,{steps:4});
    await page.waitForFunction(()=> {
      const end=document.querySelector('#end'),marker=document.querySelector('#playhead');
      const position=parseFloat(marker.style.left)*Number(end.max)/100;
      return !marker.hidden && end.valueAsNumber<265 && position>=32 && position<=end.valueAsNumber;
    });
    await page.mouse.up();
    const drumLoopEnd=await page.locator('#end').inputValue();
    await page.keyboard.up('s');
    await page.keyboard.up('a');
    await page.locator('#playhead').waitFor({state:'hidden'});
    await openCode();
    await page.locator('#code').fill(`const chip=await useSoundChip('mp2k');
chip.setReverb(0);chip.setPreset(CH1,'/demo-kit.json');
await chip.scheduleNotes([{frame:0,track:CH1,note:60},{frame:1,track:CH1,note:60,off:true},{frame:12,track:CH1,note:62},
  {frame:13,track:CH1,note:62,off:true},{frame:24,track:CH1,note:60},{frame:24,track:CH1,note:62},
  {frame:36,track:CH1,note:60,off:true},{frame:36,track:CH1,note:62,off:true}]);`);
    async function bouncedKit() {
      await openCode();
      // Keep the preceding keyboard note's release and reverb out of the FIFO comparison.
      await page.waitForFunction(()=>window.pcm.every(stream=>!stream.slice(-2048).some(Boolean)));
      await page.evaluate(()=>window.pcm.forEach(stream=>{stream.length=0;}));
      return render();
    }
    const originalKit=await bouncedKit();
    await tab('mapping');
    await page.locator('#kit-keys [data-key="60"]').click();
    await tab('adsr');
    assert.match(await page.locator('#split-env-target').textContent(),/C4 · PCM · .*demo-metal-tick.wav.json \(shared WAV preset\)/);
    assert.equal(await releaseField.getAttribute('max'),'255');
    await releaseField.fill('0');
    await releaseField.press('Tab');
    await tab('mapping');
    await page.locator('#kit-keys [data-key="62"]').click();
    await tab('adsr');
    assert.match(await page.locator('#split-env-target').textContent(),/D4 · PCM/);
    assert.equal(await releaseField.inputValue(),'0');
    await tab('keyboard');
    for (const key of ['a','s']) {
      await page.keyboard.down(key);
      await page.waitForFunction(()=>window.pcmVoices.some(([wav,,release])=>wav==='demo-metal-tick.wav' && release===0));
      await page.keyboard.up(key);
      await page.waitForFunction(()=>!window.pcmVoices.length);
    }
    const dryKit=await bouncedKit();
    for (const [side,frame] of [[1,1],[0,13]]) {
      const start=frame*224;
      assert.ok(originalKit[side].slice(start,start+224).some(Boolean));
      assert.ok(dryKit[side].slice(start,start+224).every(v=>v===0));
    }
    const energy=(stream,frame)=>stream.slice(frame*224,(frame+4)*224).reduce((n,v)=>n+Math.abs(v),0);
    assert.ok(energy(dryKit[1],0)>energy(dryKit[0],0));
    assert.ok(energy(dryKit[0],12)>energy(dryKit[1],12));
    assert.ok(dryKit.every(stream=>energy(stream,24)>0));
    await page.getByLabel('Menu',{exact:true}).click();
    const panDownload=page.waitForEvent('download');
    await page.locator('#export-cassette').click();
    const panZip=await fs.readFile(await (await panDownload).path());
    await page.getByLabel('Menu',{exact:true}).click();
    await page.locator('#new-cassette').click();
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='New cassette.');
    await usePiano();
    await page.locator('#cassette-file').setInputFiles({name:'drum-pan.zip',mimeType:'application/zip',buffer:panZip});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    assert.deepEqual(await bouncedKit(),dryKit);
    await tab('mapping');
    await page.locator('#kit-keys [data-key="60"]').click();
    await tab('pcm');
    assert.equal(await page.locator('#end').inputValue(),drumLoopEnd);
    assert.equal(await page.locator('#start').inputValue(),'32');
    console.log('Two PCM drum keys share a draggable loop, report their own playhead and recall the edited range.');
    console.log('PCM drum keys inherit WAV pan 84, switch to opposite sides, overlap and reproduce both streams after restore.');
    // Repackage the same WAV and scripts to exercise older metadata and broken file links.
    async function variantZip(mode) {
      return Buffer.from(await page.evaluate(async({bytes,mode})=>{
        const {loadPlaygroundCassette,createPlaygroundCassetteZip}=await import('../playground/playground_cassette.js');
        const {metadata,files}=await loadPlaygroundCassette(Uint8Array.from(bytes));
        const project=metadata.mp2k;
        if (mode==='legacy') {
          delete project.programs;delete project.selectedSong;files.delete('examples/pitch-lfo.js');
          for (const path of files.keys()) if (path.startsWith('songs/')) files.delete(path);
          for (const item of project.assignments) if (item) {delete item.bank;delete item.program;}
        } else project.programs['9/99']={path:'absent.wav'};
        const entries=[...files].filter(([path])=>path!=='metadata.json').map(([path,data])=>({path,type:'binary',data}));
        return [...createPlaygroundCassetteZip(entries,{metadata:{mp2k:project}})];
      },{bytes:[...zip],mode}));
    }
    const existingProgram=await page.locator('#sample-name').textContent();
    await page.locator('#cassette-file').setInputFiles({name:'broken.zip',mimeType:'application/zip',buffer:await variantZip('broken')});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent.includes('Missing assigned instrument: absent.wav'));
    assert.equal(await page.locator('#sample-name').textContent(),existingProgram);
    await page.locator('#cassette-file').setInputFiles({name:'legacy.zip',mimeType:'application/zip',buffer:await variantZip('legacy')});
    await page.waitForFunction(()=>document.querySelector('#file-status').textContent==='Cassette imported.');
    assert.equal(await page.locator('#sample-name').textContent(),'my-bell.wav');
    await tab('controls');
    assert.equal(await page.locator('#track-voice').inputValue(),'');
    assert.equal(await page.locator('#track-voice option:enabled').count(),7);
    assert.deepEqual(errors,[]);
    await checkSongFiles();
    await checkTransportParity();
    await checkLiveIntegration();
    await checkPatternCassette();
    await checkAllocationDisplay();
    await checkSlotInspector();
    await checkEnvelopeWidth();
    await checkApuOverview();
    console.log('Factory kick / Noise kit plays three keys with PCM and both mapped Noise pitches.');
    console.log('Custom PCM / Wave split plays B3 and C4 independently on one track.');
    console.log('CH5 chord, key-up after track change, scheduled CH7 AUTO follow and workspace tabs pass.');
    console.log('Loop bass example shows its WAV, both keys and release in each playback mode.');
    console.log('Copied preset JS plays the named WAV after the keyboard switches to Reed.');
  } finally {await browser.close();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
