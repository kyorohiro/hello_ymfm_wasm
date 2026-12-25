// SPDX-License-Identifier: BSD-3-Clause
// Standalone MSM5205 UI and Code share one physical ADPCM source.
// Generated fixtures only; every speaker connection is muted before app JS.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),http=require('node:http'),path=require('node:path');
const {createHash}=require('node:crypto'),{pathToFileURL}=require('node:url'),{tmpdir}=require('node:os'),{chromium,webkit}=require('playwright');
const repo=path.resolve(__dirname,'..'),hash=data=>createHash('sha256').update(data).digest('hex');
const config={root:path.join(repo,'docs'),entry:'/synth-huc6280/index.html',engines:'chromium,webkit',out:path.join(tmpdir(),'huc-msm5205-browser.json'),screenshots:path.join(tmpdir(),'huc-msm5205-images')};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check,label,timeout=25000){const end=Date.now()+timeout;while(Date.now()<end){if(await check())return;await wait(25);}throw Error('Timeout: '+label);}
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm','.json':'application/json','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.ico':'image/x-icon'};
const served=new Map(),missing=[],external=[],httpErrors=[],blockedMonaco=[],results=[];
let holdStartupResponse=false;const startupResponses=[];
function releaseStartup(){holdStartupResponse=false;for(const send of startupResponses.splice(0))send();}

function wav(hz=440,seconds=4){
  const rate=8000,frames=rate*seconds,bytes=Buffer.alloc(44+frames*2);bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*2,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(frames*2,40);
  for(let i=0;i<frames;i++)bytes.writeInt16LE(Math.round(8000*Math.sin(i*2*Math.PI*hz/rate)),44+i*2);return bytes;
}
async function fixtures(){const {prepareMSM5205Sample}=await import(pathToFileURL(path.join(repo,'docs/js/msm5205_sample.js')).href);const original=wav(),other=wav(660);const encoded=await prepareMSM5205Sample(original,{rate:12});return{original,other,raw:Buffer.from(encoded.data),bad:Buffer.from('not a PCM WAV file'),oversize:Buffer.alloc(65537,0x77)};}

function installSilentAudit(){
  const Context=window.AudioContext??window.webkitAudioContext,Worklet=window.AudioWorkletNode,connect=AudioNode.prototype.connect,disconnect=AudioNode.prototype.disconnect;
  const contexts=[],nodes=[],meters=[],info=new WeakMap(),captureMutes=[],uploads=[];let capture=null,next=0,holdUpload=false,dropState=false,droppedStates=0;
  window.AudioContext=class extends Context{constructor(...args){super(...args);contexts.push(this);}};if(window.webkitAudioContext)window.webkitAudioContext=window.AudioContext;
  window.AudioWorkletNode=class extends Worklet{constructor(context,name,...args){super(context,name,...args);const item={node:this,name,connected:false};nodes.push(item);info.set(this,item);if(name==='tetorica-msm5205'){const post=this.port.postMessage.bind(this.port);this.port.postMessage=(message,transfer)=>{if(dropState&&message?.action?.type==='state'){dropState=false;droppedStates++;return;}if(holdUpload&&message?.action?.type==='prepare'){uploads.push(()=>post(message,transfer));return;}return post(message,transfer);};}}};
  AudioNode.prototype.connect=function(destination,...args){if(info.has(this))info.get(this).connected=true;if(destination!==this.context.destination)return connect.call(this,destination,...args);const analyser=this.context.createAnalyser(),mute=this.context.createGain();analyser.fftSize=4096;mute.gain.value=0;connect.call(this,analyser,...args);connect.call(analyser,mute);connect.call(mute,destination);meters.push({source:this,analyser,mute});return destination;};
  AudioNode.prototype.disconnect=function(...args){if(info.has(this))info.get(this).connected=false;return disconnect.apply(this,args);};
  const muted=()=>meters.every(x=>x.mute.gain.value===0)&&captureMutes.every(x=>x.gain.value===0);
  async function prepare(){if(capture)return;const source=meters.findLast(x=>x.source.context.state==='running')?.source;if(!source)throw Error('No post-Master output');const name='huc-msm-ui-audit-'+(++next),url=URL.createObjectURL(new Blob([`class C extends AudioWorkletProcessor{constructor(){super();this.p=null;this.port.onmessage=({data})=>this.p={id:data.id,pcm:new Float32Array(data.frames),at:0};}process(inputs,outputs){for(const x of outputs[0])x.fill(0);const p=this.p;if(p){const n=Math.min(128,p.pcm.length-p.at),x=inputs[0]?.[0];for(let i=0;i<n;i++)p.pcm[p.at+i]=x?.[i]??0;p.at+=n;if(p.at===p.pcm.length){this.p=null;this.port.postMessage(p,[p.pcm.buffer]);}}return true;}}registerProcessor('${name}',C);`],{type:'text/javascript'}));
    try{await source.context.audioWorklet.addModule(url);}finally{URL.revokeObjectURL(url);}const node=new AudioWorkletNode(source.context,name,{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]}),mute=source.context.createGain();mute.gain.value=0;captureMutes.push(mute);connect.call(source,node);connect.call(node,mute);connect.call(mute,source.context.destination);let pending=null;
    node.port.onmessage=({data})=>{if(pending?.id===data.id){const item=pending;pending=null;clearTimeout(item.timer);item.resolve(data.pcm);}};capture={take:frames=>new Promise((resolve,reject)=>{if(pending)throw Error('Concurrent capture');const id=++next,timer=setTimeout(()=>{pending=null;reject(Error('PCM capture timeout'));},8000);pending={id,resolve,reject,timer};node.port.postMessage({id,frames});})};}
  async function take(){await prepare();const data=(await capture.take(10240)).subarray(2048),rate=meters.findLast(x=>x.source.context.state==='running').source.context.sampleRate;let peak=0,squares=0;for(const x of data){if(!Number.isFinite(x))throw Error('Nonfinite PCM');peak=Math.max(peak,Math.abs(x));squares+=x*x;}const amplitude=hz=>{let s=0,c=0;for(let i=0;i<data.length;i++){const p=i*2*Math.PI*hz/rate;s+=data[i]*Math.sin(p);c+=data[i]*Math.cos(p);}return 2*Math.hypot(s,c)/data.length;};return{rate,peak,rms:Math.sqrt(squares/data.length),hz440:amplitude(440),hz660:amplitude(660),hz293:amplitude(440*2/3),muted:muted()};}
  window.__msmUiAudit={take,dropNextState(){dropState=true;},droppedStates:()=>droppedStates,holdUpload(value){holdUpload=value;},heldUploads:()=>uploads.length,releaseUploads(){holdUpload=false;for(const post of uploads.splice(0))try{post();}catch{}},graph:()=>({contexts:contexts.length,destinationConnections:meters.length,muted:muted(),worklets:nodes.filter(x=>!x.name.startsWith('huc-msm-ui-audit')).map(({name,connected})=>({name,connected}))})};
}

const graph=page=>page.evaluate(()=>__msmUiAudit.graph());
const ui=page=>page.locator('#msm5205Controls').evaluate(node=>({...node.dataset}));
const audio=page=>page.evaluate(()=>__msmUiAudit.take());
const wave=page=>page.locator('#msmSampleWave').evaluate(canvas=>({data:canvas.toDataURL(),...canvas.dataset,width:canvas.width,height:canvas.height}));
const codeStatus=page=>page.evaluate(async()=>{const p=__msmUiProbe,s=await p.m.getState();return{sourceId:s.sourceId,revision:s.revision,state:s.state,rate:s.rate,loop:s.loop,sample:s.sample?{bytes:s.sample.bytes,frames:s.sample.frames}:null,ticks:p.motion.ticks,id:p.m.id};});
async function tab(page,id){await page.locator(`[data-huc-chip-tab="${id}"]`).click();assert.equal(await page.locator(`[data-huc-chip-tab="${id}"]`).getAttribute('aria-selected'),'true');}
async function load(page,filename,format){await page.locator('#msmSampleSelect').selectOption(filename);if(format)await page.locator('#msmSampleFormat').selectOption(format);const revision=(await ui(page)).revision;await page.locator('#msmLoadSample').click();await until(()=>ui(page).then(x=>x.busy==='false'&&x.revision!==revision),'load '+filename);return ui(page);}
async function rate(page,value){await page.locator('#msmRate').focus();await page.keyboard.press('Home');for(let i=0;i<value;i++)await page.keyboard.press('ArrowUp');await page.locator('#synthTitle').click();await until(()=>ui(page).then(x=>Number(x.defaultRate)===value),'Rate '+value);}
async function playing(page){await until(()=>ui(page).then(x=>x.sourceState==='playing'),'MSM playing');}
async function stopped(page){await until(()=>ui(page).then(x=>x.sourceState!=='playing'&&x.busy==='false'),'MSM stopped');await wait(100);}
async function files(page){if(await page.locator('#hucFilesPanel').isHidden())await page.locator('#hucFilesToggle').click();await until(()=>page.locator('#hucFileImportButton').isEnabled(),'Files ready');}
async function source(page,text){await files(page);await page.locator('#hucFilesTree [data-file-path="/index.js"]').click();await page.locator('#synthInputCodeTab').click();await page.locator('#synthCodeEditor').waitFor({state:'visible'});await page.locator('#synthCodeEditor').fill(text);}
async function run(page){await page.locator('#synthCodeRunButton').click();await until(async()=>{const error=await page.locator('#synthCodeError').textContent();if(error)throw Error(error);return page.evaluate(()=>Boolean(globalThis.__msmUiProbe?.ready));},'Code ready');}
async function mix(page,muted){await tab(page,'mixer');const button=page.locator('[data-cdrom2-source="msm5205"] [data-mixer-mute]');if((await button.getAttribute('aria-pressed')==='true')!==muted)await button.click();await tab(page,'msm5205');await wait(100);}
const CODE=`const h=await useSoundChip('huc6280');const m=await useSoundChip('msm5205');
await h.initialize();await h.setWaveform(0,Array.from({length:32},(_,i)=>Math.round(15.5+15.5*Math.sin(i*Math.PI/16))));await h.setVolume(0,16);await h.setPan(0,15,15);await h.noteOn(0,'A3');
const motion=await livePrepare('msm-ui-motion',()=>({ticks:0}));globalThis.__msmUiProbe={h,m,motion,ready:true};
liveLoop('melody',async()=>{motion.ticks++;await sleep(.04);});`;
const REUSE=`const m=await useSoundChip('msm5205');await m.play();const motion=await livePrepare('msm-ui-motion',()=>({ticks:0}));globalThis.__msmUiProbe={m,motion,ready:true};liveLoop('melody',async()=>{motion.ticks++;await sleep(.04);});`;
const APPLY=`const saved=globalThis.__msmUiProbe;const m=await useSoundChip('msm5205');const motion=await livePrepare('msm-ui-motion',()=>({ticks:0}));if(m.id!==saved.m.id||motion!==saved.motion)throw Error('Apply lost shared source or context');saved.applied=true;liveLoop('melody',async()=>{motion.ticks++;await sleep(.04);});`;

async function check(browser,name,origin,f){
  const page=await browser.newPage({viewport:{width:1240,height:1050},serviceWorkers:'block'}),checks=[],measurements={},errors=[],consoleErrors=[];let stage='startup';page.setDefaultTimeout(25000);await page.addInitScript(installSilentAudit);
  page.on('pageerror',error=>errors.push(error.stack??error.message));page.on('console',message=>{if(message.type()==='error'&&!/cdnjs|Failed to load resource/.test(message.text()+' '+message.location().url))consoleErrors.push(message.text());});page.on('response',response=>{if(response.status()>=400)httpErrors.push({url:response.url(),status:response.status()});});
  await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.hostname==='cdnjs.cloudflare.com'){blockedMonaco.push(url.href);return route.abort();}if(url.origin!==origin&&!['blob:','data:'].includes(url.protocol)){external.push(url.href);return route.abort();}return route.continue();});
  const step=text=>{stage=text;checks.push(text);console.log('CHECK '+name+': '+text);};
  try{
    await page.goto(origin+config.entry);await files(page);await tab(page,'msm5205');
    step('Files and WAV/raw ADPCM loading are passive and display actual decoded waveform and bounded capacity');
    const chooser=page.waitForEvent('filechooser');await page.locator('#msmAddFiles').click();await(await chooser).setFiles([]);await until(()=>page.locator('#hucFilesStatus').textContent().then(x=>/Added 0 file/i.test(x)),'empty chooser import settled');assert.equal((await graph(page)).contexts,0);
    const names=['tone440.wav','tone660.wav','tone440.adpcm','invalid.wav','oversize.adpcm'],buffers=[f.original,f.other,f.raw,f.bad,f.oversize];await page.locator('#hucFilesInput').setInputFiles(names.map((filename,i)=>({name:filename,mimeType:filename.endsWith('.wav')?'audio/wav':'application/octet-stream',buffer:buffers[i]})));
    for(const filename of names)await until(()=>page.locator(`#msmSampleSelect option[value="/${filename}"]`).count().then(Boolean),'sample selector '+filename);assert.equal((await graph(page)).contexts,0);await rate(page,12);
    const draft=await page.locator('#synthCodeEditor').inputValue(),first=await load(page,'/tone440.wav','wav'),firstWave=await wave(page);assert.equal(first.assetBytes,String(f.raw.length));assert.equal(first.assetFrames,String(f.raw.length*2));assert(Number(firstWave.binCount)>0&&Number(firstWave.peak)>0);assert.match(await page.locator('#msmSampleInfo').textContent(),/64\s*(?:KiB|KB)|65536|65,536/);assert.equal((await graph(page)).contexts,0);
    const raw=await load(page,'/tone440.adpcm','adpcm');assert.equal(raw.assetBytes,String(f.raw.length));assert.equal(raw.assetFrames,String(f.raw.length*2));assert.equal((await wave(page)).data,firstWave.data,'raw and generated WAV share the exact decoded waveform');assert.equal((await graph(page)).contexts,0);

    step('Invalid, oversized and cancelled loads preserve the current sample, waveform, source files and Code draft');
    const kept=await ui(page),keptWave=(await wave(page)).data;
    for(const[filename,format]of [['/invalid.wav','wav'],['/oversize.adpcm','adpcm']]){await page.locator('#msmSampleSelect').selectOption(filename);await page.locator('#msmSampleFormat').selectOption(format);await page.locator('#msmLoadSample').click();await until(()=>ui(page).then(x=>x.busy==='false'),'invalid load settles');assert.equal((await ui(page)).revision,kept.revision);assert.equal((await wave(page)).data,keptWave);assert.match(await page.locator('#msmSourceStatus').textContent(),/fail|invalid|exceed|64|WAV|65536/i);}
    await page.locator('#msmSampleSelect').selectOption('/tone660.wav');await page.locator('#msmSampleFormat').selectOption('wav');await page.evaluate(()=>{document.querySelector('#msmLoadSample').click();document.querySelector('#msmCancelLoad').click();});await until(()=>ui(page).then(x=>x.busy==='false'),'cancel settles');await wait(150);assert.equal((await ui(page)).revision,kept.revision);assert.equal((await wave(page)).data,keptWave);
    await page.evaluate(()=>{document.querySelector('#msmLoadSample').click();document.querySelector('#stopAudio').click();});await until(()=>ui(page).then(x=>x.busy==='false'),'Stop fences passive preparation');await wait(150);assert.equal((await ui(page)).revision,kept.revision);assert.equal((await wave(page)).data,keptWave);assert.equal(await page.locator('#synthCodeEditor').inputValue(),draft);for(const filename of names)assert(await page.locator(`#hucFilesTree [data-file-path="/${filename}"]`).count());assert.equal((await graph(page)).contexts,0);

    step('Stop fences same-turn Play and delayed first Worklet startup; later Rate/Loop and Mixer use one final route');
    await page.evaluate(()=>{document.querySelector('#msmPlay').click();document.querySelector('#stopAudio').click();});await wait(150);assert.notEqual((await ui(page)).sourceState,'playing');assert.equal((await ui(page)).revision,kept.revision);assert.equal((await graph(page)).contexts,0,'same-turn Stop wins before the first audio task');
    // Worklet module requests bypass page.route in some engines. Hold the
    // actual server response instead, retaining an ordinary browser fetch.
    holdStartupResponse=true;await page.locator('#msmPlay').click();await until(()=>startupResponses.length===1,'first Worklet module held');assert(await page.locator('#msmStop').isEnabled(),'local Stop stays enabled while Play is starting');await page.locator('#msmStop').click();await wait(100);releaseStartup();await until(()=>page.locator('#msmPlay').isEnabled(),'cancelled startup settles');await stopped(page);assert.equal((await ui(page)).revision,kept.revision);assert.equal((await audio(page)).peak,0,'late first Worklet preparation cannot restart stopped playback');measurements.cancelledStartup=await graph(page);
    await page.locator('#msmLoop').check();await page.locator('#msmPlay').click();await playing(page);measurements.uiPlay=await audio(page);assert(measurements.uiPlay.hz440>.005&&measurements.uiPlay.muted);const route=await graph(page);assert.equal(route.contexts,1);assert.equal(route.destinationConnections,1);assert.equal(route.worklets.filter(x=>x.name==='tetorica-msm5205'&&x.connected).length,1);
    step('Playback heads follow live selections, boundary drags and Full range');
    const monitor=()=>page.evaluate(()=>({
      ram:document.querySelector('#msmRamTrack .msm-play-head').style.left,
      wave:document.querySelector('#msmWaveTrack .msm-play-head').style.left,
      label:document.querySelector('#msmReadout').textContent,
      span:document.querySelector('#msmPlayingRange').textContent
    }));
    const firstHead=await monitor();
    await until(async()=>{const next=await monitor();return next.ram!==firstHead.ram&&next.wave!==firstHead.wave;},'cursor advance',3000);
    assert.match((await monitor()).label,/RAM \$[0-9A-F]{4} [HL]/);
    const loopSpan=(await monitor()).span;
    const canvas=page.locator('#msmSampleWave');
    await canvas.scrollIntoViewIfNeeded();
    const rect=await canvas.boundingBox();
    await page.mouse.move(rect.x+rect.width*.25,rect.y+55);await page.mouse.down();
    await page.mouse.move(rect.x+rect.width*.75,rect.y+55);await page.mouse.up();
    assert(Number(await page.getAttribute('#msmRangeInfo','data-start'))>0);
    const selectionSpan=async()=> '↶ Loop ['+await page.getAttribute('#msmRangeInfo','data-start')+', '+await page.getAttribute('#msmRangeInfo','data-end')+')';
    await until(async()=>(await monitor()).span===await selectionSpan(),'apply new selection on release');
    const selectedSpan=await selectionSpan();
    assert.notEqual(selectedSpan,loopSpan);
    await page.mouse.move(rect.x+rect.width*.75,rect.y+55);await page.mouse.down();
    await page.mouse.move(rect.x+rect.width*.66,rect.y+55);
    await until(async()=>(await monitor()).span===await selectionSpan()&&await selectionSpan()!==selectedSpan,'move the loop end before releasing');
    await page.mouse.up();
    await page.click('#msmFocus');
    assert.equal((await monitor()).span,await selectionSpan());
    assert(await page.isVisible('#msmRamTrack .msm-play-head'));
    await page.click('#msmFit');await page.click('#msmFull');
    await until(async()=>(await monitor()).span===loopSpan,'restore full range during Play');
    await rate(page,10);
    await until(()=>ui(page).then(x=>x.activeRate==='10'),'live Rate');
    assert((await audio(page)).hz293>.005,'Rate changes pitch before replay');
    await page.locator('#msmLoop').uncheck();
    await until(()=>ui(page).then(x=>x.activeLoop==='false'),'disable loop without Replay');
    await stopped(page);
    await page.locator('#msmPlay').click();await playing(page);await until(()=>ui(page).then(x=>x.activeRate==='10'&&x.activeLoop==='false'),'Replay applies Rate and Loop');measurements.replay=await audio(page);assert(measurements.replay.hz293>.005);await mix(page,true);assert.equal((await audio(page)).peak,0);await mix(page,false);assert((await audio(page)).rms>.005);await page.locator('#msmStop').click();await stopped(page);assert.equal((await audio(page)).peak,0);

    step('Keyboard owns the physical cursor until key release');
    await page.locator('#synthTitle').click();
    await page.keyboard.down('a');
    try{
      await until(()=>page.isVisible('#msmWaveTrack .msm-play-head'),'keyboard playhead',3000);
      assert.match((await monitor()).span,/Play/);
      await page.check('#msmLoop');
      await until(()=>ui(page).then(x=>x.activeLoop==='true'),'enable Loop while holding key');
      await page.click('[data-msm-rate-delta="1"]');
      await until(()=>ui(page).then(x=>x.activeRate==='11'&&x.sourceState==='playing'),'held key live Rate');
      await page.click('[data-msm-rate-delta="-1"]');
      await until(()=>ui(page).then(x=>x.activeRate==='10'&&x.sourceState==='playing'),'restore held key Rate');
    }finally{await page.keyboard.up('a');}
    await stopped(page);
    assert(await page.isHidden('#msmRamTrack .msm-play-head'));
    await page.uncheck('#msmLoop');
    step('A saved selection restores the same rate, loop and length in Code');
    await page.click('#msmSaveRange');
    await until(()=>page.inputValue('#msmSampleSelect').then(path=>path.startsWith('/samples/')),'saved ADPCM');
    const clipPath=await page.inputValue('#msmSampleSelect');
    await rate(page,12);await page.check('#msmLoop');
    step('UI and guarded Code share the same ADPCM RAM, and Code sample loads update the displayed decoded wave');
    await source(page,CODE);await run(page);const shared=await codeStatus(page);assert.equal(shared.sourceId,(await ui(page)).sourceId);assert.equal(shared.sample.bytes,f.raw.length);assert.equal(String(shared.revision),(await ui(page)).revision);
    const restored=await page.evaluate(async path=>{
      const m=__msmUiProbe.m;
      await m.loadMemory(path);await m.play();
      const state=await m.getState();await m.stop();return state;
    },clipPath);
    assert.equal(restored.rate,10);assert.equal(restored.loop,false);
    assert.equal(restored.length,f.raw.length*2);assert.equal(restored.sample.path,clipPath);
    step('Code loop offset is absolute and its stop clears both monitors');
    await page.evaluate(()=>__msmUiProbe.m.play({offset:321,length:12000,loop:true}));
    await until(async()=>/Loop \[321, 12321\)/.test((await monitor()).span),'Code loop range',3000);
    const address=Number((await monitor()).label.split(' · ')[1]);
    assert(address>=321&&address<12321);
    assert(await page.isChecked('#msmLoop'));
    assert(await page.isEnabled('#msmFull'));
    await rate(page,11);
    await until(async()=>(await codeStatus(page)).rate===11,'Rate follows the UI during Code playback');
    assert.match((await monitor()).span,/Loop \[321, 12321\)/);
    await canvas.scrollIntoViewIfNeeded();
    const codeRect=await canvas.boundingBox();
    await page.mouse.move(codeRect.x+codeRect.width*.15,codeRect.y+40);await page.mouse.down();
    await page.mouse.move(codeRect.x+codeRect.width*.8,codeRect.y+40);await page.mouse.up();
    await until(async()=>(await monitor()).span===await selectionSpan(),'live range in Code');
    await page.click('#msmFull');
    await page.evaluate(()=>__msmUiProbe.m.stop());
    await stopped(page);
    assert(await page.isHidden('#msmWaveTrack .msm-play-head'));
    assert(await page.isHidden('#msmRamTrack .msm-play-span'));
    const beforeCodeWave=(await wave(page)).data;await page.evaluate(async()=>{await __msmUiProbe.m.loadSample({sampleRate:8000,channels:[Float32Array.from({length:8000},(_,i)=>.25*Math.sin(i*2*Math.PI*660/8000))]},{rate:12});});await until(()=>ui(page).then(x=>x.revision!==String(shared.revision)),'Code load reflected in UI');assert.notEqual((await wave(page)).data,beforeCodeWave);assert.equal((await ui(page)).assetBytes,'4000');assert.equal((await codeStatus(page)).sourceId,shared.sourceId);

    step('Rate, Loop, UI sample replacement, Play/Stop and Apply preserve running Code loops and source ownership');
    const ticks=(await codeStatus(page)).ticks;await rate(page,12);await page.locator('#msmLoop').check();await page.locator('#msmPlay').click();await playing(page);measurements.codeAsset=await audio(page);assert(measurements.codeAsset.hz660>.005,'UI Play uses the RAM installed by Code');await page.locator('#msmStop').click();await stopped(page);
    // Stop may correctly retire an endpoint with an in-flight UI state poll.
    // A passive load then has no native transfer to hold. Explicitly acquire
    // and acknowledge this physical player before testing upload cancellation.
    const uploadReady=await page.evaluate(()=>__msmUiProbe.m.play({rate:12,loop:true}));
    assert.equal(uploadReady.state,'playing');
    const uploadRoute=await graph(page);assert.equal(uploadRoute.worklets.filter(x=>x.name==='tetorica-msm5205'&&x.connected).length,1);
    const retainedBeforeUpload=await ui(page);assert.equal(retainedBeforeUpload.sourceState,'playing');measurements.uploadPrecondition={state:retainedBeforeUpload,graph:uploadRoute};
    await page.locator('#msmSampleSelect').selectOption('/tone440.wav');await page.locator('#msmSampleFormat').selectOption('wav');await page.evaluate(()=>__msmUiAudit.holdUpload(true));await page.locator('#msmLoadSample').click();await until(()=>page.evaluate(()=>__msmUiAudit.heldUploads()===1),'held native RAM transfer');await page.locator('#msmCancelLoad').click();await until(()=>ui(page).then(x=>x.busy==='false'),'native transfer cancelled');await page.evaluate(()=>__msmUiAudit.releaseUploads());await wait(150);assert.equal((await ui(page)).revision,retainedBeforeUpload.revision);await page.locator('#msmPlay').click();await playing(page);assert((await audio(page)).hz660>.005,'late native upload cannot replace the retained asset');
    await load(page,'/tone440.wav','wav');await page.locator('#msmPlay').click();await playing(page);await wait(100);assert((await codeStatus(page)).ticks>ticks);assert.match(await page.locator('#synthCodeState').textContent(),/Running|Playing/);assert.equal((await codeStatus(page)).sourceId,shared.sourceId);assert.equal((await graph(page)).contexts,1);assert.equal((await graph(page)).destinationConnections,1);assert.equal((await graph(page)).worklets.filter(x=>x.name==='tetorica-msm5205'&&x.connected).length,1);
    const beforeRpc=await ui(page);console.log('CHECK '+name+': dropping one MSM state RPC; awaiting its real bounded20s timeout');measurements.rpcError=await page.evaluate(async()=>{__msmUiAudit.dropNextState();try{await __msmUiProbe.m.getState();return'allowed';}catch(error){return error.message;}});assert.match(measurements.rpcError,/timed out|closed|unavailable/i);assert.equal(await page.evaluate(()=>__msmUiAudit.droppedStates()),1);await until(()=>ui(page).then(x=>x.sourceState!=='playing'),'failed RPC retires broken source');assert.equal((await ui(page)).revision,beforeRpc.revision);assert.equal((await ui(page)).sourceId,beforeRpc.sourceId);await page.locator('#msmPlay').click();await playing(page);assert((await audio(page)).hz440>.005,'UI replay recovers after a no-onError RPC timeout');assert.equal((await graph(page)).worklets.filter(x=>x.name==='tetorica-msm5205'&&x.connected).length,1);
    await source(page,APPLY);await page.locator('#synthCodeApplyButton').click();await until(()=>page.evaluate(()=>Boolean(__msmUiProbe.applied)),'Apply retains prepared context');await page.locator('#msmStop').click();await stopped(page);assert((await audio(page)).rms>.001,'MSM Stop leaves the HuC Code voice sounding');

    step('Code Stop retains the sample for UI Play and new Code, while old guarded clients cannot restart it');
    const retained=await ui(page);await page.locator('#synthCodeStopButton').click();await until(()=>page.locator('#synthCodeState').textContent().then(x=>/Stopped|Idle/.test(x)),'Code Stop');await wait(150);assert.equal((await audio(page)).peak,0);assert.equal(await page.evaluate(async()=>{try{await __msmUiProbe.m.play();return'allowed';}catch(error){return error.name;}}),'AbortError');assert.equal((await ui(page)).revision,retained.revision);assert.equal((await ui(page)).assetBytes,retained.assetBytes);
    await page.locator('#msmPlay').click();await playing(page);assert((await audio(page)).hz440>.005);await page.locator('#msmStop').click();await stopped(page);await page.evaluate(()=>{__msmUiProbe.ready=false;});await source(page,REUSE);await run(page);assert((await audio(page)).hz440>.005);assert.equal((await codeStatus(page)).sourceId,shared.sourceId);await page.locator('#synthCodeStopButton').click();await wait(150);assert.equal((await audio(page)).peak,0);

    step('Sample controls preserve musical keyboard focus, use accessible steppers, and fit1240/390 without extra audio routes');
    for(const width of [1240,390]){await page.setViewportSize({width,height:1050});await tab(page,'msm5205');await page.locator('#msmRate').focus();await page.keyboard.press('End');await until(()=>ui(page).then(x=>x.defaultRate==='15'),'Rate End');await page.keyboard.press('Home');await until(()=>ui(page).then(x=>x.defaultRate==='0'),'Rate Home');await page.locator('[data-msm-rate-delta="1"]').click();await until(()=>ui(page).then(x=>x.defaultRate==='1'),'Rate button');
      await page.locator('#msmRate').scrollIntoViewIfNeeded();const box=await page.locator('#msmRate').boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+16,y,{steps:4});await page.mouse.up();await until(()=>ui(page).then(x=>x.defaultRate==='3'),'Rate pointer drag');
      assert.match(await page.locator('#msmRateHz').textContent(),/Hz/);await page.locator('#synthTitle').click();await page.keyboard.press('a');await wait(60);assert.equal((await audio(page)).peak,0,'MSM page does not accidentally trigger a HuC key');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await fs.mkdir(config.screenshots,{recursive:true});await page.screenshot({path:path.join(config.screenshots,name+'-'+width+'.png'),fullPage:true});}
    measurements.graph=await graph(page);assert.equal(measurements.graph.contexts,1);assert.equal(measurements.graph.destinationConnections,1);assert(measurements.graph.muted);assert.deepEqual(errors,[]);assert.deepEqual(consoleErrors,[]);return{browser:name,passed:true,checks,measurements,pageErrors:errors,consoleErrors};
  }catch(error){await fs.mkdir(config.screenshots,{recursive:true});await page.screenshot({path:path.join(config.screenshots,name+'-failure.png'),fullPage:true}).catch(()=>{});error.receipt={browser:name,passed:false,error:error.stack,checks,measurements,diagnostic:{stage,ui:await ui(page).catch(()=>null),status:await page.locator('#msmSourceStatus').textContent().catch(()=>''),codeError:await page.locator('#synthCodeError').textContent().catch(()=>''),graph:await graph(page).catch(()=>null)},pageErrors:errors,consoleErrors};throw error;}
  finally{releaseStartup();await page.close();}
}

async function main(){
  for(const arg of process.argv.slice(2)){const m=/^--(root|entry|engines|out|screenshots)=(.+)$/.exec(arg);assert(m,'Unknown argument '+arg);config[m[1]]=m[2];}config.root=path.resolve(config.root);assert(config.entry.startsWith('/')&&!/[?#]/.test(config.entry));const engines=config.engines.split(',');assert(engines.length&&engines.every(x=>['chromium','webkit'].includes(x)));
  const f=await fixtures(),server=http.createServer(async(req,res)=>{try{const pathname=new URL(req.url,'http://localhost').pathname;if(pathname==='/favicon.ico'){res.writeHead(204).end();return;}const filename=path.resolve(config.root,'.'+decodeURIComponent(pathname));assert(filename.startsWith(config.root+path.sep));const bytes=await fs.readFile(filename),key=path.relative(config.root,filename).split(path.sep).join('/'),metadata={bytes:bytes.length,sha256:hash(bytes)};if(served.has(key))assert.deepEqual(served.get(key),metadata,'Served asset changed');served.set(key,metadata);const send=()=>res.writeHead(200,{'Content-Type':mime[path.extname(filename)]??'application/octet-stream','Cache-Control':'no-store'}).end(bytes);if(holdStartupResponse&&pathname.endsWith('/msm5205_worklet.js'))startupResponses.push(send);else send();}catch(error){missing.push({url:req.url,error:error.message});res.writeHead(404).end(error.message);}});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});const origin='http://127.0.0.1:'+server.address().port;let failure=null;
  try{for(const name of engines){const browser=await({chromium,webkit}[name]).launch({headless:true,...(name==='chromium'?{args:['--mute-audio']}:{})});try{results.push(await check(browser,name,origin,f));}finally{await browser.close();}}assert.deepEqual(missing,[]);assert.deepEqual(external,[]);assert.deepEqual(httpErrors,[]);}catch(error){failure=error;if(error.receipt)results.push(error.receipt);}finally{server.closeIdleConnections?.();server.closeAllConnections?.();if(server.listening)await new Promise(resolve=>server.close(resolve));}
  const receipt={schemaVersion:1,passed:!failure,root:config.root,entry:config.entry,physicalOutputMuted:true,listeningPerformed:false,checkerSha256:hash(await fs.readFile(__filename)),fixtures:Object.fromEntries(Object.entries(f).map(([name,data])=>[name,{bytes:data.length,sha256:hash(data)}])),results,missing,external,httpErrors,expectedBlockedMonaco:blockedMonaco,assets:Object.fromEntries([...served].sort(([a],[b])=>a.localeCompare(b))),...(failure?{error:failure.stack}:{})};await fs.mkdir(path.dirname(config.out),{recursive:true});await fs.writeFile(config.out,JSON.stringify(receipt,null,2)+'\n');if(failure)throw failure;console.log(JSON.stringify({passed:true,runs:results.length,checks:results.reduce((n,x)=>n+x.checks.length,0),out:config.out}));
}
module.exports={wav,fixtures};if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
