// SPDX-License-Identifier: BSD-3-Clause
// Real HuC6280 WASM / AudioWorklet, with the final output muted during checks.
const {chromium, webkit} = require('playwright');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const {gzipSync} = require('node:zlib');
const {pathToFileURL} = require('node:url');

// Self-authored register sequences; no commercial game files or recordings.
const vgmWave = Array.from({length:32},(_,i)=>i<8?31:i<16?3:i<24?20:8);
const secondWave = Array.from({length:32},(_,i)=>(i%4)*10);
const lfoWave = Array.from({length:32},(_,i)=>(i*7)%32);
const write = (register,value) => [0xb9,register,value];
const vgmWait = [0x61,0xe8,0x03];
function upload(channel,wave,{volume=24,balance=255}={}) {
  return [...write(0,channel),...write(4,64),...write(4,0),...wave.flatMap(value=>write(6,value)),
    ...write(5,balance),...write(2,254),...write(3,0),...write(7,0),...write(4,128|volume)];
}
function hesProbe(){
  // The driver entry receives the song ID in A. Use it as the PSG channel.
  const program=[0x8d,0,8];
  const commands=[...write(1,255),...upload(0,vgmWave).slice(3)];
  for(let i=0;i<commands.length;i+=3)program.push(0xa9,commands[i+2],0x8d,commands[i+1],8);
  program.push(0xa9,7,0x8d,2,0x14,0x60);
  const bytes=Buffer.alloc(32+program.length);
  bytes.set([72,69,83,77,0,2,0,0x40,255,248,1]);
  bytes.write('DATA',16);bytes.writeUInt32LE(program.length,20);bytes.writeUInt32LE(8192,24);
  bytes.set(program,32);
  return bytes;
}
function vgmBytes(commands,clock=3579545) {
  const bytes=Buffer.alloc(256+commands.length);bytes.write('Vgm ');
  bytes.writeUInt32LE(bytes.length-4,4);bytes.writeUInt32LE(0x171,8);
  bytes.writeUInt32LE(0xcc,0x34);bytes.writeUInt32LE(clock,0xa4);bytes.set(commands,256);return bytes;
}
function makeVgm() {
  return vgmBytes([...write(1,255),...write(9,0),...upload(0,vgmWave,{volume:25}),...vgmWait,
    ...write(2,120),...vgmWait,...write(4,0),...upload(2,secondWave,{volume:20,balance:247}),...vgmWait,
    ...write(4,0),...write(0,4),...write(5,255),...write(7,144),...write(4,151),...vgmWait,...write(4,0),0x66]);
}
function makePagedVgm() {
  const commands=[...write(1,255),...write(9,0)];
  for(let i=0;i<29;i++) commands.push(...upload(2,Array.from({length:32},(_,index)=>(index+i)%32)),...vgmWait,...write(4,0));
  return vgmBytes([...commands,0x66]);
}
function makeLongVgm() {
  const prefix=[...write(1,255),...write(9,0),...upload(0,vgmWave),...vgmWait];
  return vgmBytes(Buffer.concat([Buffer.from(prefix),Buffer.alloc(500_000,0x70),Buffer.from([0x66])]));
}
function period(channel,value) {
  const raw=value===4096?0:value;
  return [...write(0,channel),...write(2,raw&255),...write(3,raw>>8)];
}
function makeLfoVgm() {
  return vgmBytes([...write(1,255),...write(9,0),...upload(0,vgmWave,{volume:25,balance:253}),...period(0,700),
    ...upload(1,lfoWave,{volume:19,balance:223}),...period(1,913),...write(8,7),...write(9,2),...vgmWait,
    ...write(0,0),...write(4,25),...write(0,1),...write(4,19),0x66]);
}
const streamPcm=Buffer.from(Array.from({length:3500},(_,i)=>0xe0|Math.round(15.5+15.5*Math.sin(i*Math.PI/16))));
function makePcmVgm({missing=false}={}) {
  const block=Buffer.alloc(7);block.set([0x67,0x66,missing?6:5]);block.writeUInt32LE(streamPcm.length,3);
  const frequency=Buffer.alloc(6);frequency.set([0x92,0]);frequency.writeUInt32LE(7000,2);
  const setup=[...write(1,255),...write(9,0),...write(0,2),...write(5,0xbd),...write(4,0xc0|22),
    0x90,0,0x1b,2,6,0x91,0,5,1,0];
  return vgmBytes(Buffer.concat([block,streamPcm,Buffer.from(setup),frequency,
    Buffer.from([0x95,0,0,0,1,0x61,0x44,0xac,0x94,0,0x66])]));
}
const directPcm=Buffer.from(Array.from({length:2205},(_,i)=>0xe0|Math.round(15.5+15.5*Math.sin(i*Math.PI/12))));
function makeDirectPcmVgm({irregular=false}={}) {
  const commands=[...write(1,255),...write(9,0),...write(0,3),...write(5,0xcb),...write(4,0xc0|23)];
  for(let index=0;index<directPcm.length;index++) commands.push(...write(6,directPcm[index]),irregular&&index===12?0x76:0x77);
  return vgmBytes([...commands,...write(4,0),0x66]);
}
function makePcmVolumeVariantsVgm() {
  const block=Buffer.alloc(7);block.set([0x67,0x66,5]);block.writeUInt32LE(streamPcm.length,3);
  const commands=[...write(1,255),...write(9,0),0x90,0,0x1b,2,6,0x91,0,5,1,0];
  for(const [volume,pan,rate]of[[12,0xcb,7000],[27,0xcb,7000],[20,0xcb,7000],[27,0xbd,7000],[27,0xcb,8000]]) {
    commands.push(...write(0,2),...write(5,pan),...write(4,0xc0|volume),0x92,0,rate&255,rate>>8,0,0,
      0x95,0,0,0,1,0x61,0x44,0xac,0x94,0,...write(4,0));
  }
  for(const [wave,volume,balance]of[[vgmWave,23,255],[vgmWave,24,255],[vgmWave,24,0xbd],[secondWave,24,255]]) {
    commands.push(...upload(0,wave,{volume,balance}),...vgmWait,...write(4,0));
  }
  commands.push(0x66);
  return vgmBytes(Buffer.concat([block,streamPcm,Buffer.from(commands)]));
}
function makeWav() {
  const rate=44100,frames=rate*5,channels=2,bytes=Buffer.alloc(44+frames*channels*2);
  bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);
  bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(channels,22);bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*channels*2,28);
  bytes.writeUInt16LE(channels*2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(bytes.length-44,40);
  for(let i=0;i<frames;i++) for(let ch=0;ch<channels;ch++) bytes.writeInt16LE(Math.round(Math.sin(i/rate*Math.PI*2*220)*(ch===0?.6:.3)*32767),44+(i*channels+ch)*2);
  return bytes;
}

const config = {root:path.resolve(__dirname, '../docs'), entry:'/synth-huc6280/index.html',
  out:'/private/tmp/tetorica-huc6280-synth-browser.json', screenshots:null};
for (let i = 2; i < process.argv.length; i++) {
  const key = process.argv[i].replace(/^--/, '');
  assert(['root','entry','out','screenshots'].includes(key), 'Usage: --root DIR --entry /index.html --out REPORT [--screenshots DIR]');
  const value = process.argv[++i]; assert(value, `Missing --${key}`);
  config[key] = key === 'entry' ? value : path.resolve(value);
}
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm',
  '.json':'application/json','.webp':'image/webp','.png':'image/png'};

async function exportProject(page) {
  const shown=await page.locator('#hucFilesPanel').isVisible();
  if(!shown)await page.locator('#hucFilesToggle').click();
  await page.locator('#hucFileImportButton').waitFor({state:'attached'});
  if(!await page.locator('#synthMenu').evaluate(node=>node.open))await page.locator('#synthMenuButton').click();
  const pending=page.waitForEvent('download');await page.locator('#hucProjectExportButton').click();
  const download=await pending,bytes=await fs.readFile(await download.path());
  if(!shown)await page.locator('#hucFilesToggle').click();
  const {loadPlaygroundCassette}=await import(pathToFileURL(path.join(__dirname,'../docs/playground/playground_cassette.js')).href);
  return{bytes,project:await loadPlaygroundCassette(bytes)};
}
function presetEntries(project) {
  return [...project.files].filter(([name])=>name.startsWith('presets/')&&/\.huc6280\.json$/i.test(name));
}

async function checkEngine(name, engine, origin) {
  const browser = await engine.launch({headless:true,...(name==='chromium'?{args:['--mute-audio']}:{})});
  const errors = [], failed = [], external = [], checks = [],heldWaveEdits=[];
  let stage = 'startup';
  try {
    if(config.screenshots)await fs.mkdir(config.screenshots,{recursive:true});
    const page = await browser.newPage({acceptDownloads:true,viewport:{width:1180,height:1000}});
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {if (response.status() >= 400) failed.push({url:response.url(),status:response.status()});});
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin || ['data:','blob:'].includes(url.protocol)) return route.continue();
      external.push(url.href); return route.abort();
    });
    await page.addInitScript(() => {
      const audit = window.audit = {contexts:[],worklets:[],analysers:[],mutes:[],nextId:0,presetMessages:[],noteCommands:[]};
      const post=MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage=function(data,...args) {
        if(['noteOn','noteOff','stop','loadPreset','setPreset'].includes(data?.method))audit.noteCommands.push({method:data.method,id:typeof data.args?.[0]==='string'?data.args[0]:null});
        if(['setPreset','loadPreset'].includes(data?.method)) audit.presetMessages.push({method:data.method,
          dataLength:data.args?.[0]?.dda?.data?.length??0,elided:data.ddaDataUnchanged===true});
        if(audit.holdDdaCommit&&data?.method==='loadPreset'&&data.args?.[0]?.dda?.name==='slow-commit.wav') {
          audit.holdDdaCommit=false;audit.releaseDdaCommit=()=>post.call(this,data,...args);return;
        }
        return post.call(this,data,...args);
      };
      const Context = window.AudioContext ?? window.webkitAudioContext;
      const Worklet = window.AudioWorkletNode, connect = AudioNode.prototype.connect;
      window.AudioContext = class extends Context {constructor(...args) {super(...args);audit.contexts.push(this);}};
      if (window.webkitAudioContext) window.webkitAudioContext = window.AudioContext;
      AudioNode.prototype.connect = function(destination, ...args) {
        if (destination === this.context.destination) {
          const analyser = this.context.createAnalyser(); analyser.fftSize = 4096;
          const mute = this.context.createGain(); mute.gain.value = 0;
          audit.mutes.push(mute);
          audit.analysers.push(analyser);
          connect.call(this, analyser);connect.call(analyser, mute);connect.call(mute, destination);
          return destination;
        }
        return connect.call(this, destination, ...args);
      };
      window.AudioWorkletNode = class extends Worklet {constructor(...args) {super(...args);audit.worklets.push(this);}};
      audit.read = () => new Promise((resolve,reject) => {
        const node = audit.worklets.at(-1), id = --audit.nextId;
        if (!node) return reject(new Error('No HuC6280 worklet'));
        const timer = setTimeout(() => {node.port.removeEventListener('message',receive);reject(new Error('Audit read timeout'));},5000);
        function receive({data}) {
          if (data.id !== id) return;
          clearTimeout(timer);node.port.removeEventListener('message',receive);
          data.error ? reject(new Error(data.error)) : resolve(data.value);
        }
        node.port.addEventListener('message',receive);node.port.start();node.port.postMessage({id,method:'read',args:[]});
      });
      audit.sample = () => {
        const analyser = audit.analysers.at(-1);
        if (!analyser) return {rms:0,peak:0,finite:true};
        const values = new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(values);
        const mean = values.reduce((sum,value) => sum+value,0)/values.length;
        let squares=0,peak=0;
        for (const value of values) {squares+=(value-mean)**2;peak=Math.max(peak,Math.abs(value));}
        return {rms:Math.sqrt(squares/values.length),peak,finite:values.every(Number.isFinite)};
      };
    });
    const check = label => {stage=label;checks.push(label);console.log(`CHECK ${name}: ${label}`);};
    const read = () => page.evaluate(() => window.audit.read());
    const wait = async predicate => {
      for (let i=0;i<120;i++) {const state=await read();if(predicate(state)) return state;await page.waitForTimeout(25);}
      throw new Error(`State did not settle: ${JSON.stringify(await read())}`);
    };
    const sound = () => page.waitForFunction(() => {const s=window.audit.sample();return s.finite&&s.rms>.0001;});
    const silent = () => page.waitForFunction(() => window.audit.sample().rms<.000001);
    const radio = (id,value) => page.locator(`#${id} [role="radio"][data-choice-value="${value}"]`);
    let finishBoot;
    const boot=new Promise(resolve=>{finishBoot=resolve;});
    await page.route('**/synth.js?*',async route=>{await boot;await route.fallback();});
    const navigation=page.goto(origin+config.entry);
    try {
      await page.waitForSelector('#hucStartup');
      assert(await page.locator('main').evaluate(node=>node.inert));
    } finally { finishBoot(); }
    await navigation;
    await page.waitForSelector('#hucStartup',{state:'detached'});
    await page.locator('.huc-monitor summary').click();
    assert(await page.locator('.huc-monitor').evaluate(el=>el.offsetHeight<55));
    await page.locator('.huc-monitor summary').click();
    await page.waitForFunction(() => document.querySelector('#voiceEditor canvas'));
    check('Setting restores preferences without opening audio');
    const preferences=['#hucActivityEnabled','#hucSettingLive','#hucSettingHighlight'];
    await page.click('#settingChipTab');
    for(const id of preferences){assert(await page.isChecked(id));await page.uncheck(id);}
    await page.reload();await page.waitForSelector('#hucStartup',{state:'detached'});
    await page.click('#settingChipTab');
    for(const id of preferences){assert(!await page.isChecked(id));await page.check(id);}
    await page.click('#huc6280ChipTab');
    check('local assets, lazy audio and selected white icon');
    assert.match(await page.title(),/Tetorica HuC6280 Synth/);
    assert.equal(await page.evaluate(() => window.audit.contexts.length),0);
    assert(await page.locator('.product-icon').evaluate(img => img.complete&&img.naturalWidth===1254));
    check('HES uses the header default, accepts a different ID and selects an extracted VGM without opening audio');
    await page.click('#synthMenuButton');await page.click('#loadHes');
    await page.setInputFiles('#hesInput',{name:'probe.hes',mimeType:'application/octet-stream',buffer:hesProbe()});
    await page.waitForFunction(()=>!document.querySelector('#hesCapture').disabled);
    assert.equal(await page.inputValue('#hesTrack'),'2');
    await page.fill('#hesTrack','4');await page.fill('#hesSeconds','2');
    assert(await page.isHidden('#hesSong'));
    check('HES ZIP selects a source, caps M3U length and captures the chosen song');
    const {createStoredZipBytes}=await import(pathToFileURL(path.join(__dirname,'../docs/vgm_analyzer/stored_zip.js')).href);
    const zip=createStoredZipBytes([
      {name:'a/other.hes',data:hesProbe()},
      {name:'b/probe.hes',data:hesProbe()},
      {name:'b/list.m3u',data:Buffer.from('probe.hes::HES,2,First,6:00\nprobe.hes::HES,$04,Probe title,0:02\n')}
    ]);
    await page.setInputFiles('#hesInput',{name:'collection.zip',mimeType:'application/zip',buffer:Buffer.from(zip)});
    await page.waitForSelector('#hesSource');
    await page.selectOption('#hesSource',{index:1});
    await page.waitForSelector('#hesSong');
    assert.equal(await page.inputValue('#hesSeconds'),'300');
    assert.match(await page.textContent('#hesMessage'),/limit/);
    await page.selectOption('#hesSong',{index:2});
    assert.match(await page.inputValue('#hesSong'),/Probe title/);
    assert.equal(await page.inputValue('#hesTrack'),'4');
    assert.equal(await page.inputValue('#hesSeconds'),'2');
    await page.click('#hesCapture');
    await page.waitForFunction(()=>document.querySelector('#hucSongSelect').value==='/vgm/probe-hes-4-2s.vgm' || document.querySelector('#vgmStatus').dataset.error==='true');
    assert.equal(await page.inputValue('#hucSongSelect'),'/vgm/probe-hes-4-2s.vgm',await page.textContent('#vgmStatus'));
    await page.locator('#hucSongPlayButton:enabled').waitFor({state:'attached'});
    assert.equal(await page.locator('[data-vgm-voice]').count(),1);
    assert.equal(await page.evaluate(()=>window.audit.contexts.length),0);
    assert.match(await page.textContent('[data-vgm-voice] small'),/CH5/);
    check('HES worker stops oversized DDA captures without replacing the current VGM');
    const {counter,mixCounter}=await import(pathToFileURL(path.join(__dirname,'../docs/synth-huc6280/hes_test_fixture.mjs')).href);
    await page.click('#synthMenuButton');await page.click('#loadHes');
    await page.setInputFiles('#hesInput',{name:'counter.hes',mimeType:'application/octet-stream',buffer:Buffer.from(counter(0))});
    await page.waitForFunction(()=>document.querySelector('#hesTrack').value==='0'&&!document.querySelector('#hesCapture').disabled);
    await page.fill('#hesSeconds','300');
    await page.click('#hesCapture');
    await page.waitForFunction(()=>document.querySelector('#vgmStatus').textContent.includes('fewer seconds'));
    assert.equal(await page.inputValue('#hucSongSelect'),'/vgm/probe-hes-4-2s.vgm');
    assert.equal(await page.locator('[data-vgm-voice]').count(),1);
    check('VGM analysis is passive and the import control is discoverable');
    assert(await page.locator('#loadVgm').isHidden());
    await page.locator('#synthMenuButton').click();
    assert(await page.locator('#loadVgm').isVisible());
    await page.locator('#synthMenuButton').click();
    assert.equal(await page.locator('#vgmKeepLoudestPcm').isChecked(),true);
    await page.locator('#vgmFileInput').setInputFiles({name:'original-pce.vgm',mimeType:'application/octet-stream',buffer:makeVgm()});
    await page.waitForFunction(()=>document.querySelectorAll('[data-vgm-voice]').length===3);
    assert.equal(await page.evaluate(()=>window.audit.contexts.length),0);
    assert.equal(await page.locator('#instrumentName').inputValue(),'Sine');
    check('WAV conversion is passive, bounded five-bit PCM and needs no audio device');
    await radio('source','dda').click();assert(await page.locator('#loadDdaAudio').isVisible());
    assert.equal(await page.locator('#keyboard .key:not([disabled])').count(),0);
    await page.locator('#ddaAudioFileInput').setInputFiles({name:'dac-test.wav',mimeType:'audio/wav',buffer:makeWav()});
    await page.waitForFunction(()=>document.querySelector('#ddaLoadStatus').textContent.includes('Loaded'));
    assert.equal(await page.evaluate(()=>window.audit.contexts.length),0);
    assert((await page.locator('#ddaInfo').textContent()).includes('dac-test.wav'));
    await page.locator('#resetPreset').click();await page.waitForFunction(()=>document.querySelector('#source [data-choice-value="wave"]').getAttribute('aria-checked')==='true');
    check('real AudioWorklet and six physical wave voices');
    // Derive actual performance keys rather than depending on one fret layout.
    const keys=await page.locator('#keyboard .key:not([disabled])').evaluateAll(nodes=>[...new Set(nodes.map(node=>node.dataset.key))].slice(0,7));
    assert.equal(keys.length,7);
    let finishAudio;
    const gate=new Promise(resolve=>{finishAudio=resolve;});
    await page.route('**/huc6280_wasm.wasm',async route=>{await gate;await route.fallback();});
    await page.evaluate(()=>document.activeElement?.blur());
    await page.keyboard.down(keys[0]);
    try {
      await page.waitForSelector('#hucLoading');
      await page.keyboard.press(keys[1]);
    } finally {finishAudio();}
    await page.waitForSelector('#hucLoading',{state:'hidden'});
    let state=await wait(s=>s.voices.length===1);
    await page.waitForSelector('#huc6280ChipTab.is-sounding');
    assert.equal(await page.locator('#hucChannelTabs .is-sounding').count(),1);
    assert.equal(state.capacity,6);
    await sound();
    await page.keyboard.up(keys[0]);
    await wait(s=>s.voices.length===0);
    for(const key of keys.slice(0,6)) await page.keyboard.down(key);
    state=await wait(s=>s.voices.length===6);
    await page.waitForFunction(()=>document.querySelectorAll('#hucChannelTabs .is-sounding').length===6);
    assert.equal(new Set(state.voices.map(v=>v.channel)).size,6);await sound();
    const oldest=state.voices[0].id;
    await page.keyboard.down(keys[6]);state=await wait(s=>s.voices.length===6&&!s.voices.some(v=>v.id===oldest));
    await page.keyboard.up(keys[0]);assert.equal((await read()).voices.length,6,'stolen release preserves replacement');
    for(const key of keys.slice(1)) await page.keyboard.up(key);
    await wait(s=>s.voices.length===0);await silent();
    check('Master boost, live pitch and two synchronized wheels');
    await page.locator('#masterVolume').evaluate(input=>{input.value='3.8';input.dispatchEvent(new Event('input',{bubbles:true}));});
    assert.equal(await page.locator('#masterVolumeValue').textContent(),'380%');
    assert.equal(await page.locator('#masterVolume').getAttribute('data-boosted'),'true');
    await page.locator('#masterVolume').evaluate(input=>{input.value='.7';input.dispatchEvent(new Event('input',{bubbles:true}));});
    await page.keyboard.down(keys[1]);state=await wait(s=>s.voices.length===1);const owner=state.voices[0].id;
    await page.locator('#pitchBend').evaluate(input=>{input.value='1.5';input.dispatchEvent(new Event('input',{bubbles:true}));});
    state=await wait(s=>s.pitch===1.5);assert.equal(state.voices[0].id,owner);
    assert.equal(await page.locator('#keyboardPitchBend').inputValue(),'1.5');
    await page.locator('#keyboardPitchBend').dispatchEvent('pointercancel');await wait(s=>s.pitch===0);
    assert.equal(await page.locator('#pitchBend').inputValue(),'0');await page.keyboard.up(keys[1]);await silent();
    check('noise uses CH5/CH6, changes clock live and retains musical key input');
    await radio('source','noise').click();await wait(s=>s.preset.source==='noise');
    await page.keyboard.down(keys[0]);await page.keyboard.down(keys[1]);
    state=await wait(s=>s.voices.length===2);assert.deepEqual(state.voices.map(v=>v.channel).sort(),[4,5]);await sound();
    const owners=state.voices.map(v=>v.id);
    await page.locator('[data-stepper-for="noiseFrequency"][data-stepper-delta="1"]').click();
    state=await wait(s=>s.preset.noise.frequency===17);assert.deepEqual(state.voices.map(v=>v.id),owners);
    assert(await page.locator('#pitchBend').isDisabled());
    await page.keyboard.up(keys[0]);await page.keyboard.up(keys[1]);await silent();
    await page.locator('#levelSection > summary').click();
    assert.equal(await page.locator('#levelSection').evaluate(node=>node.open),false);
    check('one waveform canvas, five-bit drawing and software/hardware labels');
    await radio('source','wave').click();await wait(s=>s.preset.source==='wave');
    assert.equal(await page.locator('#levelSection').evaluate(node=>node.open),false,'editing preserves collapsed sections');
    await page.locator('#levelSection > summary').click();
    assert.equal(await page.locator('#waveSection canvas').count(),1);
    const before=(await read()).preset.wave;
    const canvas=page.locator('#waveCanvas'),box=await canvas.boundingBox();
    // A slow software Attack makes an accidental envelope restart visible in
    // the real channel-level register, rather than only in a DOM key marker.
    const beforeWavePreset=(await read()).preset,envelopePreset={...beforeWavePreset,name:'Held wave edit envelope',envelope:{enabled:true,attack:.7,decay:.1,sustain:.35,release:.3}};
    await page.locator('#presetFileInput').setInputFiles({name:'held-wave-envelope.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(envelopePreset))});
    await wait(s=>s.preset.name===envelopePreset.name);await page.keyboard.down(keys[0]);state=await wait(s=>s.voices.length===1);
    const waveOwner={...state.voices[0]},heldLevel=Math.max(0,Math.min(31,envelopePreset.volume+Math.round(20*Math.log10(.35)/1.5)));
    // Attack also passes through the eventual sustain level; wait past both
    // timed stages before using the native volume as a restart detector.
    await page.waitForTimeout((envelopePreset.envelope.attack+envelopePreset.envelope.decay)*1000+150);
    await wait(s=>(s.registers[waveOwner.channel][4]&31)===heldLevel);const waveCommands=await page.evaluate(()=>window.audit.noteCommands.length);
    assert(box);await page.mouse.move(box.x+box.width*.2,box.y+box.height*.25);await page.mouse.down();
    await page.mouse.move(box.x+box.width*.6,box.y+box.height*.7,{steps:12});await page.mouse.up();
    state=await wait(s=>JSON.stringify(s.preset.wave)!==JSON.stringify(before));
    assert.equal(state.preset.wave.length,32);assert(state.preset.wave.every(v=>Number.isInteger(v)&&v>=0&&v<=31));
    assert.deepEqual(state.voices,[waveOwner],'Drawing retains the same physical note owner');assert.equal(state.registers[waveOwner.channel][4]&31,heldLevel,'Drawing does not restart the slow Attack');assert(state.registers[waveOwner.channel][4]&128);await sound();
    const waveEditCommands=await page.evaluate(from=>window.audit.noteCommands.slice(from),waveCommands);assert(!waveEditCommands.some(command=>['noteOn','noteOff','stop','loadPreset'].includes(command.method)),'Wave edits do not generate new note/envelope ownership');
    check('Immediate updates a held Wave before pointer-up and Manual waits for Apply');
    const timing=value=>page.locator(`[data-choice-for="waveTiming"][data-choice-value="${value}"]`).click();
    await timing('immediate');
    await canvas.scrollIntoViewIfNeeded();
    const dragBox=await canvas.boundingBox();
    await page.mouse.move(dragBox.x+dragBox.width*.4,dragBox.y+dragBox.height*.85);await page.mouse.down();
    const immediate=await wait(s=>JSON.stringify(s.preset.wave)!==JSON.stringify(state.preset.wave));
    assert.deepEqual(immediate.voices,[waveOwner]);
    await page.mouse.move(dragBox.x+dragBox.width*.8,dragBox.y+dragBox.height*.15);await page.mouse.up();
    const final=await wait(s=>JSON.stringify(s.preset.wave)!==JSON.stringify(immediate.preset.wave));
    await timing('apply');
    await canvas.scrollIntoViewIfNeeded();
    const manualBox=await canvas.boundingBox();
    await page.mouse.move(manualBox.x+manualBox.width*.5,manualBox.y+manualBox.height*.15);
    await page.mouse.down();await page.mouse.up();
    assert.deepEqual((await read()).preset.wave,final.preset.wave);
    await page.locator('#waveApply').click();
    const applied=await wait(s=>JSON.stringify(s.preset.wave)!==JSON.stringify(final.preset.wave));
    assert.deepEqual(applied.voices,[waveOwner]);
    assert.equal(applied.registers[waveOwner.channel][4]&31,heldLevel);
    assert(!await page.evaluate(from=>window.audit.noteCommands.slice(from).some(c=>['noteOn','noteOff','stop'].includes(c)),waveCommands));
    await timing('release');
    await page.keyboard.up(keys[0]);state=await wait(s=>s.voices.length===0);assert(state.tails.some(voice=>voice.id===waveOwner.id),'Key-up still releases the original software envelope');await silent();
    heldWaveEdits.push({target:'main',owner:waveOwner,heldLevel,afterLevel:heldLevel,editCommands:waveEditCommands,keyUpReleased:true});
    await page.locator('#presetFileInput').setInputFiles({name:'wave-envelope-restore.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...state.preset,name:beforeWavePreset.name,envelope:beforeWavePreset.envelope}))});
    state=await wait(s=>s.preset.name===beforeWavePreset.name&&s.preset.envelope.attack===beforeWavePreset.envelope.attack);
    assert.match(await page.locator('#voiceEditor').textContent(),/Software.*[Ee]nvelope/);
    check('cancelled waveform strokes retain the original data and held note');
    const committed=state.preset.wave;
    await page.keyboard.down(keys[0]);state=await wait(s=>s.voices.length===1);const cancelledOwner=state.voices[0].id;
    await canvas.evaluate(node=>node.addEventListener('pointerdown',event=>{window.audit.pointerId=event.pointerId;},{once:true}));
    await canvas.scrollIntoViewIfNeeded();
    const cancelBox=await canvas.boundingBox();
    await page.mouse.move(cancelBox.x+cancelBox.width*.3,cancelBox.y+cancelBox.height*.3);await page.mouse.down();
    assert(await canvas.evaluate(node=>node.hasPointerCapture(window.audit.pointerId)));
    await canvas.dispatchEvent('pointercancel',{pointerId:await page.evaluate(()=>window.audit.pointerId)});await page.mouse.up();
    state=await read();assert.deepEqual(state.preset.wave,committed);assert.equal(state.voices[0].id,cancelledOwner);
    await page.keyboard.up(keys[0]);await silent();
    check('hardware LFO reserves CH2 for mono carrier, and live rate retains ownership');
    await page.locator('[data-wave-target="lfo"]').click();
    const main=state.preset.wave;
    await page.locator('[data-wave-shape="square"]').click();
    state=await wait(s=>s.preset.lfo.wave.filter(v=>v===31).length===16);assert.deepEqual(state.preset.wave,main);
    await page.locator('#lfoEnabled').check();await wait(s=>s.capacity===1&&s.preset.lfo.enabled);
    await page.keyboard.down(keys[0]);state=await wait(s=>s.voices.length===1);assert.equal(state.voices[0].channel,0);await sound();
    state=await wait(s=>(s.registers[0][4]&31)===s.preset.volume);
    let lfoOwner=state.voices[0].id;
    check('held LFO and carrier waveform edits retain note ownership, gate levels and eventual key-up');
    const lfoHeldVoice={...state.voices[0]},lfoControls=[state.registers[0][4],state.registers[1][4]],modulatorBefore=state.preset.lfo.wave,mainBefore=state.preset.wave;
    const lfoCommandStart=await page.evaluate(()=>window.audit.noteCommands.length);
    await canvas.scrollIntoViewIfNeeded();const lfoBox=await canvas.boundingBox();assert(lfoBox);
    await page.mouse.move(lfoBox.x+lfoBox.width*.25,lfoBox.y+lfoBox.height*.3);await page.mouse.down();await page.mouse.move(lfoBox.x+lfoBox.width*.65,lfoBox.y+lfoBox.height*.65,{steps:8});await page.mouse.up();
    state=await wait(s=>JSON.stringify(s.preset.lfo.wave)!==JSON.stringify(modulatorBefore));assert.deepEqual(state.voices,[lfoHeldVoice]);assert.deepEqual(state.preset.wave,mainBefore);
    assert.deepEqual([state.registers[0][4],state.registers[1][4]],lfoControls,'Modulator editing preserves both current gate/attenuation values');await sound();
    const drawnLfo=state.preset.lfo.wave;await page.locator('[data-wave-shape="triangle"]').click();state=await wait(s=>JSON.stringify(s.preset.lfo.wave)!==JSON.stringify(drawnLfo));
    assert.deepEqual(state.voices,[lfoHeldVoice]);assert.deepEqual([state.registers[0][4],state.registers[1][4]],lfoControls);
    const retainedModulator=state.preset.lfo.wave;await page.locator('[data-wave-target="main"]').click();await page.locator('[data-wave-shape="saw"]').click();
    state=await wait(s=>JSON.stringify(s.preset.wave)!==JSON.stringify(mainBefore));assert.deepEqual(state.voices,[lfoHeldVoice]);assert.deepEqual(state.preset.lfo.wave,retainedModulator);assert.deepEqual([state.registers[0][4],state.registers[1][4]],lfoControls);await sound();
    const lfoEditCommands=await page.evaluate(from=>window.audit.noteCommands.slice(from),lfoCommandStart);assert(!lfoEditCommands.some(command=>['noteOn','noteOff','stop','loadPreset'].includes(command.method)));
    heldWaveEdits.push({target:'lfo-and-carrier',owner:lfoHeldVoice,controls:lfoControls,editCommands:lfoEditCommands,generatedShape:true,keyUpReleased:true});
    await page.locator('[data-wave-target="lfo"]').click();
    await page.keyboard.up(keys[0]);await wait(s=>s.voices.length===0);await silent();
    await page.keyboard.down(keys[0]);state=await wait(s=>s.voices.length===1);lfoOwner=state.voices[0].id;
    await page.locator('[data-stepper-for="lfoFrequency"][data-stepper-delta="1"]').click();
    state=await wait(s=>s.preset.lfo.frequency===33);assert.equal(state.voices[0].id,lfoOwner);
    await page.keyboard.down(keys[1]);state=await wait(s=>s.voices.length===1&&s.voices[0].id!==lfoOwner);
    await page.keyboard.up(keys[0]);assert.equal((await read()).voices.length,1);
    await page.keyboard.up(keys[1]);await silent();
    check('preset save, atomic rejected import, round trip and Playground code');
    const downloadPromise=page.waitForEvent('download');await page.locator('#savePreset').click();const download=await downloadPromise;
    const saved=JSON.parse(await fs.readFile(await download.path(),'utf8'));
    assert.equal(saved.format,'tetorica-huc6280-voice');assert.equal(saved.lfo.enabled,true);
    await page.locator('#presetFileInput').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{"format":"wrong"}')});
    await page.waitForFunction(()=>document.querySelector('#audioStatus').dataset.error==='true');
    assert.deepEqual((await read()).preset,saved);
    await page.locator('#resetPreset').click();await wait(s=>!s.preset.lfo.enabled);
    await page.locator('#presetFileInput').setInputFiles({name:'voice.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(saved))});
    state=await wait(s=>s.preset.lfo.enabled);assert.deepEqual(state.preset,saved);
    await page.locator('#copyCode').click();assert.match(await page.locator('#codeOutput').inputValue(),/pce\.setWaveform/);
    check('VGM voice selection, exact wave bytes, editing and preset round trip');
    await page.locator('[data-vgm-voice="1"]').click();
    state=await wait(s=>JSON.stringify(s.preset.wave)===JSON.stringify(vgmWave)&&s.preset.volume===25);
    assert.equal(state.preset.envelope.enabled,false);assert.equal(state.preset.lfo.enabled,false);
    assert.equal(state.capacity,6);assert.equal(state.voices.length,0);
    // Native state can be visible before the host finishes its queued pitch/read
    // acknowledgements. Selection is published only when onSelect completes.
    await page.waitForFunction(()=>document.querySelector('[data-vgm-voice="1"]')?.getAttribute('aria-pressed')==='true');
    assert.equal(await page.locator('[data-vgm-voice="1"]').getAttribute('aria-pressed'),'true');
    await page.keyboard.down(keys[0]);await wait(s=>s.voices.length===1);await sound();await page.keyboard.up(keys[0]);await silent();
    await page.locator('[data-wave-target="main"]').click();await page.locator('[data-wave-shape="saw"]').click();
    await wait(s=>JSON.stringify(s.preset.wave)!==JSON.stringify(vgmWave));
    assert.equal(await page.locator('[data-vgm-voice][aria-pressed="true"]').count(),0);
    await page.locator('[data-vgm-voice="1"]').click();state=await wait(s=>JSON.stringify(s.preset.wave)===JSON.stringify(vgmWave));
    const imported=state.preset,saveImport=page.waitForEvent('download');await page.locator('#savePreset').click();
    assert.deepEqual(JSON.parse(await fs.readFile(await(await saveImport).path(),'utf8')),imported);
    await page.locator('#resetPreset').click();await wait(s=>s.preset.name==='Sine');
    await page.locator('#presetFileInput').setInputFiles({name:'imported.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(imported))});
    await wait(s=>JSON.stringify(s.preset)===JSON.stringify(imported));
    check('VGM files, failures, VGZ and cancelled analysis retain held sound');
    await page.keyboard.down(keys[0]);state=await wait(s=>s.voices.length===1);const importOwner=state.voices[0].id;
    await page.locator('#vgmFileInput').setInputFiles({name:'wrong-chip.vgm',mimeType:'application/octet-stream',buffer:vgmBytes([0x66],0)});
    await page.waitForFunction(()=>document.querySelector('#vgmStatus').dataset.error==='true');
    state=await read();assert.equal(state.voices[0].id,importOwner);assert.deepEqual(state.preset,imported);
    await page.locator('#vgmFileInput').setInputFiles({name:'compressed.vgz',mimeType:'application/gzip',buffer:gzipSync(makeVgm())});
    await page.waitForFunction(()=>document.querySelector('#vgmFileName').textContent==='compressed.vgz');
    state=await read();assert.equal(state.voices[0].id,importOwner);assert.deepEqual(state.preset,imported);
    check('late file reads cannot replace the newer library or current instrument');
    await page.evaluate(()=>{
      window.audit.originalFileRead=File.prototype.arrayBuffer;
      File.prototype.arrayBuffer=function(...args) {
        if(this.name!=='stale.vgm') return window.audit.originalFileRead.apply(this,args);
        return new Promise((resolve,reject)=>{
          window.audit.releaseStale=()=>window.audit.originalFileRead.apply(this,args).then(resolve,reject);
        });
      };
    });
    await page.locator('#vgmFileInput').setInputFiles({name:'stale.vgm',mimeType:'application/octet-stream',buffer:makePagedVgm()});
    await page.waitForFunction(()=>typeof window.audit.releaseStale==='function');
    await page.locator('#vgmFileInput').setInputFiles({name:'newer.vgz',mimeType:'application/gzip',buffer:gzipSync(makeVgm())});
    await page.waitForFunction(()=>document.querySelector('#vgmFileName').textContent==='newer.vgz');
    await page.evaluate(async()=>{await window.audit.releaseStale();File.prototype.arrayBuffer=window.audit.originalFileRead;});
    assert.equal(await page.locator('#vgmFileName').textContent(),'newer.vgz');
    state=await read();assert.equal(state.voices[0].id,importOwner);assert.deepEqual(state.preset,imported);
    await page.locator('#vgmFileInput').setInputFiles({name:'long.vgm',mimeType:'application/octet-stream',buffer:makeLongVgm()});
    await page.locator('#cancelVgm').click();
    await page.waitForFunction(()=>document.querySelector('#vgmStatus').textContent.includes('cancelled'));
    await page.waitForTimeout(70);state=await read();assert.equal(state.voices[0].id,importOwner);assert.deepEqual(state.preset,imported);
    assert.equal(await page.locator('#vgmFileName').textContent(),'newer.vgz');
    await page.keyboard.up(keys[0]);await silent();
    check('Wave/Noise filters, paging and selection preserve performance keys');
    await page.locator('[data-vgm-filter="noise"]').click();assert.equal(await page.locator('[data-vgm-voice]').count(),1);
    await page.locator('[data-vgm-voice]').click();state=await wait(s=>s.preset.source==='noise'&&s.preset.noise.frequency===16);
    assert.equal(state.preset.volume,23);assert.equal(state.capacity,2);
    await page.keyboard.down(keys[0]);await wait(s=>s.voices.length===1);await sound();await page.keyboard.up(keys[0]);await silent();
    await page.locator('#vgmFileInput').setInputFiles({name:'many-waves.vgm',mimeType:'application/octet-stream',buffer:makePagedVgm()});
    await page.waitForFunction(()=>document.querySelector('#vgmFileName').textContent==='many-waves.vgm');
    assert.equal(await page.locator('[data-vgm-voice]').count(),24);await page.locator('#vgmNext').click();
    assert.equal(await page.locator('[data-vgm-voice]').count(),5);await page.locator('#vgmPrevious').click();
    assert.equal(await page.locator('[data-vgm-voice]').count(),24);
    await page.locator('[data-vgm-voice]').first().click();await wait(s=>s.preset.source==='wave');
    await page.keyboard.down(keys[0]);state=await wait(s=>s.voices.length===1);const closedOwner=state.voices[0].id;
    await page.locator('#closeVgm').click();state=await read();assert.equal(state.voices[0].id,closedOwner);
    await page.keyboard.up(keys[0]);await silent();
    check('VGM LFO pair preserves original periods, waves, rate, depth and CH2 output');
    await page.locator('#vgmFileInput').setInputFiles({name:'paired-lfo.vgz',mimeType:'application/gzip',buffer:gzipSync(makeLfoVgm())});
    await page.waitForFunction(()=>document.querySelector('#vgmFileName').textContent==='paired-lfo.vgz');
    await page.locator('[data-vgm-filter="lfo"]').click();assert.equal(await page.locator('[data-vgm-voice]').count(),1);
    await page.locator('[data-vgm-voice]').click();
    state=await wait(s=>s.preset.lfo.enabled&&s.preset.lfo.mode==='recorded');
    assert.equal(state.preset.version,3);assert.deepEqual(state.preset.wave,vgmWave);assert.deepEqual(state.preset.lfo.wave,lfoWave);
    assert.equal(state.preset.lfo.carrierPeriod,700);assert.equal(state.preset.lfo.modulatorPeriod,913);
    assert.equal(state.preset.lfo.frequency,7);assert.equal(state.preset.lfo.depth,2);assert.equal(state.preset.lfo.reset,false);
    assert.deepEqual(state.preset.lfo.output,{enabled:true,volume:19,pan:{left:13,right:15}});
    const c4=await page.locator('#keyboard .key').evaluateAll(nodes=>nodes.find(node=>node.querySelector('span')?.textContent==='C4')?.dataset.key);
    assert(c4,'keyboard exposes the C4 original-pitch trigger');
    await page.keyboard.down(c4);state=await wait(s=>s.voices.length===1);await sound();
    const lfoNote=state.voices[0].id;
    const regPeriod=(s,ch)=>(s.registers[ch][2]|((s.registers[ch][3]&15)<<8))||4096;
    assert.equal(regPeriod(state,0),700);assert.equal(regPeriod(state,1),913);assert(state.registers[1][4]&128);
    await page.locator('#pitchBend').evaluate(input=>{input.value='1';input.dispatchEvent(new Event('input',{bubbles:true}));});
    state=await wait(s=>s.pitch===1);assert.equal(regPeriod(state,0),Math.round(700/2**(1/12)));assert.equal(regPeriod(state,1),913);
    assert.equal(state.voices[0].id,lfoNote);
    await page.locator('#pitchBend').dispatchEvent('pointercancel');await wait(s=>s.pitch===0);
    check('recorded LFO controls update held notes and pair releases to silence');
    await page.locator('[data-stepper-for="lfoModulatorPeriod"][data-stepper-delta="1"]').click();
    state=await wait(s=>s.preset.lfo.modulatorPeriod===914);assert.equal(regPeriod(state,1),914);assert.equal(state.voices[0].id,lfoNote);
    await page.locator('[data-stepper-for="lfoOutputVolume"][data-stepper-delta="1"]').click();
    state=await wait(s=>s.preset.lfo.output.volume===20);assert.equal(state.registers[1][4]&31,20);
    await page.locator('#lfoReset').check();state=await wait(s=>s.preset.lfo.reset);assert(state.globals[9]&128);assert.equal(state.voices[0].id,lfoNote);
    await page.locator('#lfoReset').uncheck();await wait(s=>!s.preset.lfo.reset);
    await page.keyboard.up(c4);await wait(s=>s.voices.length===0);await silent();
    state=await read();assert.equal(state.registers[0][4]&128,0);assert.equal(state.registers[1][4]&128,0);
    check('LFO pair wave editing, preset v2 round trip and v1 migration');
    await page.locator('[data-wave-target="lfo"]').click();await page.locator('[data-wave-shape="triangle"]').click();
    state=await wait(s=>JSON.stringify(s.preset.lfo.wave)!==JSON.stringify(lfoWave));assert.deepEqual(state.preset.wave,vgmWave);
    assert.equal(await page.locator('#waveSection canvas').count(),1);
    const pairedPreset=state.preset,pairedSave=page.waitForEvent('download');await page.locator('#savePreset').click();
    assert.deepEqual(JSON.parse(await fs.readFile(await(await pairedSave).path(),'utf8')),pairedPreset);
    await page.locator('#copyCode').click();
    const pairedCode=await page.locator('#codeOutput').inputValue();assert.match(pairedCode,/pce\.writeRegister/);
    const legacy={...pairedPreset,version:1,lfo:{enabled:true,frequency:7,depth:2,wave:pairedPreset.lfo.wave}};delete legacy.dda;
    await page.locator('#presetFileInput').setInputFiles({name:'legacy-v1.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacy))});
    state=await wait(s=>s.preset.lfo.mode==='follow'&&!s.preset.lfo.output.enabled);assert.equal(state.preset.version,3);
    await page.keyboard.down(c4);state=await wait(s=>s.voices.length===1);
    assert.equal(regPeriod(state,0),regPeriod(state,1));assert.equal(state.registers[1][4]&128,0);
    await page.keyboard.up(c4);await silent();
    const legacyV2={...pairedPreset,version:2};delete legacyV2.dda;
    await page.locator('#presetFileInput').setInputFiles({name:'paired-v2.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacyV2))});
    await wait(s=>JSON.stringify(s.preset)===JSON.stringify(pairedPreset));
    check('VGM DAC streams import exact five-bit PCM, low recorded rate, Loop and channel mix');
    await page.locator('#vgmFileInput').setInputFiles({name:'stream-pcm.vgz',mimeType:'application/gzip',buffer:gzipSync(makePcmVgm())});
    await page.waitForFunction(()=>document.querySelector('#vgmFileName').textContent==='stream-pcm.vgz');
    assert.deepEqual((await read()).preset,pairedPreset,'analysis retains the instrument');
    await page.locator('[data-vgm-filter="pcm"]').click();assert.equal(await page.locator('[data-vgm-voice]').count(),1);
    assert.match(await page.locator('[data-vgm-voice] small').textContent(),/7,000 Hz/);
    await page.locator('[data-vgm-voice]').click();
    state=await wait(s=>s.preset.source==='dda'&&s.preset.dda.sampleRate===7000);
    assert.equal(state.dda.samples,streamPcm.length);assert.equal(state.preset.dda.rootNote,60);
    assert.equal(state.preset.dda.loop,true);assert.equal(state.preset.dda.speed,1);
    assert.equal(state.preset.envelope.enabled,false);assert.equal(state.preset.volume,22);
    assert(!((await page.locator('#ddaLoadStatus').textContent()).includes('dac-test.wav')),'external PCM selection clears stale audio-import status');
    assert.deepEqual(state.preset.pan,{left:11,right:13});assert(await page.locator('#ddaCanvas').isVisible());
    await page.keyboard.down(c4);state=await wait(s=>s.voices.length===1);await sound();
    const pcmOwner=state.voices[0].id;
    await page.locator('[data-vgm-filter="all"]').click();assert.equal((await read()).voices[0].id,pcmOwner);
    await page.locator('[data-stepper-for="ddaRate"][data-stepper-delta="1"]').click();
    state=await wait(s=>s.preset.dda.sampleRate===7001);assert.equal(state.voices[0].id,pcmOwner);
    await page.locator('[data-stepper-for="ddaRate"][data-stepper-delta="-1"]').click();await wait(s=>s.preset.dda.sampleRate===7000);
    check('unsupported PCM streams keep the held sound and imported PCM round trips through JSON');
    await page.locator('#vgmFileInput').setInputFiles({name:'missing-bank.vgm',mimeType:'application/octet-stream',buffer:makePcmVgm({missing:true})});
    await page.waitForFunction(()=>document.querySelector('#vgmStatus').dataset.error==='true');
    assert.equal((await read()).voices[0].id,pcmOwner);assert.equal(await page.locator('#vgmFileName').textContent(),'stream-pcm.vgz');
    await page.keyboard.up(c4);await wait(s=>s.voices.length===0);await silent();
    const pcmDownload=page.waitForEvent('download');await page.locator('#savePreset').click();
    const pcmSaved=JSON.parse(await fs.readFile(await(await pcmDownload).path(),'utf8'));
    assert.deepEqual(Buffer.from(pcmSaved.dda.data,'base64'),Buffer.from(streamPcm.map(value=>value&31)));
    await page.locator('#resetPreset').click();await wait(s=>s.preset.source==='wave');
    await page.locator('#presetFileInput').setInputFiles({name:'vgm-pcm.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(pcmSaved))});
    await wait(s=>s.preset.source==='dda'&&s.preset.dda.sampleRate===7000&&s.dda.samples===streamPcm.length);
    await page.setViewportSize({width:390,height:844});await page.waitForTimeout(120);
    assert.equal(await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth)),0);
    if(config.screenshots)await page.screenshot({path:path.join(config.screenshots,`${name}-vgm-pcm-390.png`),fullPage:true});
    await page.setViewportSize({width:1180,height:1000});await page.waitForTimeout(120);
    if(config.screenshots)await page.screenshot({path:path.join(config.screenshots,`${name}-vgm-pcm-1180.png`),fullPage:true});
    check('Direct DAC PCM imports uniform writes with exact fractional rate and explicit one-shot boundaries');
    const beforeDirect=(await read()).preset;
    await page.locator('#vgmFileInput').setInputFiles({name:'direct-pcm.vgz',mimeType:'application/gzip',buffer:gzipSync(makeDirectPcmVgm())});
    await page.waitForFunction(()=>document.querySelector('#vgmFileName').textContent==='direct-pcm.vgz');
    assert.deepEqual((await read()).preset,beforeDirect,'direct PCM analysis retains the instrument');
    await page.locator('[data-vgm-filter="pcm"]').click();assert.equal(await page.locator('[data-vgm-voice]').count(),1);
    assert.match(await page.locator('[data-vgm-voice] small').textContent(),/Direct DAC/);
    assert.match(await page.locator('[data-vgm-voice] small').textContent(),/5,512\.5 Hz/);
    await page.locator('[data-vgm-voice]').click();state=await wait(s=>s.preset.source==='dda'&&s.preset.dda.sampleRate===5512.5);
    assert.equal(state.dda.samples,directPcm.length);assert.equal(state.preset.dda.loop,false);
    assert.equal(state.preset.dda.rootNote,60);assert.equal(state.preset.dda.speed,1);assert.equal(state.preset.volume,23);
    assert.deepEqual(state.preset.pan,{left:12,right:11});assert.equal(state.preset.envelope.enabled,false);
    assert.equal(await page.locator('#ddaRate').textContent(),'5512.5');
    await page.keyboard.down(c4);await wait(s=>s.voices.length===1);await sound();
    await wait(s=>s.dda.voices.some(v=>v.ended));await silent();
    await page.keyboard.up(c4);await wait(s=>s.voices.length===0);
    await page.locator('#ddaLoop').check();await wait(s=>s.preset.dda.loop);
    await page.keyboard.down(c4);state=await wait(s=>s.voices.length===1);await sound();const directOwner=state.voices[0].id;
    await page.locator('[data-stepper-for="ddaRate"][data-stepper-delta="1"]').click();
    state=await wait(s=>s.preset.dda.sampleRate===5513.5);assert.equal(state.voices[0].id,directOwner);
    await page.locator('[data-stepper-for="ddaRate"][data-stepper-delta="-1"]').click();await wait(s=>s.preset.dda.sampleRate===5512.5);
    check('irregular direct PCM stays available as a source, without inventing a snapshot or changing held PCM');
    const beforeIrregular=(await read()).preset;
    await page.locator('#vgmFileInput').setInputFiles({name:'irregular-direct.vgm',mimeType:'application/octet-stream',buffer:makeDirectPcmVgm({irregular:true})});
    // Nonuniform DAC timing cannot become one constant-rate PCM preset, but it
    // is a valid original VGM performance. Keep it for explicit reference Play.
    await page.waitForFunction(()=>document.querySelector('#vgmFileName').textContent==='irregular-direct.vgm'&&document.querySelector('#vgmLibrary').dataset.loading==='false');
    assert.equal(await page.locator('[data-vgm-voice]').count(),0);
    assert.equal(await page.locator('#vgmStatus').getAttribute('data-error'),'false');
    assert.match(await page.locator('#vgmWarnings').textContent(),/Direct PCM omitted: direct DAC write spacing changes/);
    assert.equal(await page.locator('#hucSongSelect option[value="/vgm/irregular-direct.vgm"]').count(),1);
    assert.notEqual(await page.locator('#hucSongPlayer').getAttribute('data-state'),'playing','source import never autoplays');
    assert.equal((await read()).voices[0].id,directOwner);assert.deepEqual((await read()).preset,beforeIrregular);await sound();
    await page.keyboard.up(c4);await wait(s=>s.voices.length===0);await silent();
    const directDownload=page.waitForEvent('download');await page.locator('#savePreset').click();
    const directSaved=JSON.parse(await fs.readFile(await(await directDownload).path(),'utf8'));
    assert.equal(directSaved.dda.sampleRate,5512.5);
    assert.deepEqual(Buffer.from(directSaved.dda.data,'base64'),Buffer.from(directPcm.map(value=>value&31)));
    await page.locator('#resetPreset').click();await wait(s=>s.preset.source==='wave');
    await page.locator('#presetFileInput').setInputFiles({name:'direct-pcm.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(directSaved))});
    await wait(s=>s.preset.source==='dda'&&s.preset.dda.sampleRate===5512.5&&s.dda.samples===directPcm.length);
    await page.setViewportSize({width:390,height:844});await page.waitForTimeout(120);
    assert.equal(await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth)),0);
    if(config.screenshots)await page.screenshot({path:path.join(config.screenshots,`${name}-direct-pcm-390.png`),fullPage:true});
    await page.setViewportSize({width:1180,height:1000});await page.waitForTimeout(120);
    if(config.screenshots)await page.screenshot({path:path.join(config.screenshots,`${name}-direct-pcm-1180.png`),fullPage:true});
    check('DDA plays six hardware DAC channels, changes speed/pitch live and elides cached PCM');
    await radio('source','dda').click();
    await page.locator('#ddaAudioFileInput').setInputFiles({name:'dac-test.wav',mimeType:'audio/wav',buffer:makeWav()});
    await page.waitForFunction(()=>document.querySelector('#ddaLoadStatus').textContent.includes('Loaded'));
    state=await wait(s=>s.preset.source==='dda'&&s.dda.samples>0);
    assert.equal(state.capacity,6);assert.equal(state.preset.dda.sampleRate,11025);
    assert.equal(Object.hasOwn(state.preset.dda,'data'),false,'large PCM omitted from processor replies');
    await page.locator('#ddaLoop').check();await wait(s=>s.preset.dda.loop);
    const fullTransfers=await page.evaluate(()=>window.audit.presetMessages.filter(m=>m.dataLength>0).length);
    for(const key of keys.slice(0,6))await page.keyboard.down(key);
    state=await wait(s=>s.voices.length===6);await sound();
    const ddaOwners=state.voices.map(v=>v.id);
    for(const channel of state.voices.map(v=>v.channel))assert.equal(state.registers[channel][4]&192,192);
    assert.equal(state.globals[9]&3,0,'DDA does not use hardware LFO');
    await page.locator('[data-stepper-for="ddaSpeed"][data-stepper-delta="1"]').click();
    state=await wait(s=>s.preset.dda.speed===1.125);assert.deepEqual(state.voices.map(v=>v.id),ddaOwners);
    await page.locator('[data-stepper-for="ddaRootNote"][data-stepper-delta="1"]').click();
    state=await wait(s=>s.preset.dda.rootNote===61);assert.deepEqual(state.voices.map(v=>v.id),ddaOwners);
    await page.locator('[data-stepper-for="ddaRate"][data-stepper-delta="1"]').click();await wait(s=>s.preset.dda.sampleRate===11026);
    await page.locator('#pitchBend').evaluate(input=>{input.value='1';input.dispatchEvent(new Event('input',{bubbles:true}));});
    state=await wait(s=>s.pitch===1);assert.deepEqual(state.voices.map(v=>v.id),ddaOwners);await sound();
    await page.locator('#pitchBend').dispatchEvent('pointercancel');await wait(s=>s.pitch===0);
    assert.equal(await page.evaluate(()=>window.audit.presetMessages.filter(m=>m.dataLength>0).length),fullTransfers,'parameter edits do not resend PCM');
    await page.keyboard.down(keys[6]);await wait(s=>s.voices.length===6&&!s.voices.some(v=>v.id===ddaOwners[0]));
    await page.keyboard.up(keys[0]);assert.equal((await read()).voices.length,6);
    for(const key of keys.slice(1))await page.keyboard.up(key);await wait(s=>s.voices.length===0);await silent();
    check('DDA invalid/cancelled audio retains the current PCM and held owner');
    await page.keyboard.down(c4);state=await wait(s=>s.voices.length===1);const ddaOwner=state.voices[0].id,ddaMeta=state.preset.dda;
    await page.locator('#ddaAudioFileInput').setInputFiles({name:'broken.wav',mimeType:'audio/wav',buffer:Buffer.from('not a WAV')});
    await page.waitForFunction(()=>document.querySelector('#ddaLoadStatus').dataset.error==='true');
    state=await read();assert.equal(state.voices[0].id,ddaOwner);assert.deepEqual(state.preset.dda,ddaMeta);
    await page.evaluate(()=>{
      window.audit.audioFileRead=File.prototype.arrayBuffer;
      File.prototype.arrayBuffer=function(...args) {
        if(this.name!=='cancel.wav') return window.audit.audioFileRead.apply(this,args);
        return new Promise((resolve,reject)=>{window.audit.releaseAudio=()=>window.audit.audioFileRead.apply(this,args).then(resolve,reject);});
      };
    });
    await page.locator('#ddaAudioFileInput').setInputFiles({name:'cancel.wav',mimeType:'audio/wav',buffer:makeWav()});
    await page.waitForFunction(()=>typeof window.audit.releaseAudio==='function');await page.locator('#cancelDdaAudio').click();
    await page.evaluate(async()=>{await window.audit.releaseAudio();File.prototype.arrayBuffer=window.audit.audioFileRead;});
    state=await read();assert.equal(state.voices[0].id,ddaOwner);assert.deepEqual(state.preset.dda,ddaMeta);
    await page.keyboard.up(c4);await silent();
    check('DDA commit stage disables cancellation before a delayed Worklet acknowledgement');
    await page.evaluate(()=>{window.audit.holdDdaCommit=true;});
    await page.locator('#ddaAudioFileInput').setInputFiles({name:'slow-commit.wav',mimeType:'audio/wav',buffer:makeWav()});
    await page.waitForFunction(()=>typeof window.audit.releaseDdaCommit==='function');
    assert.match(await page.locator('#ddaLoadStatus').textContent(),/Applying/);
    assert.equal(await page.locator('#cancelDdaAudio').isVisible(),false);
    await page.evaluate(()=>window.audit.releaseDdaCommit());
    await page.waitForFunction(()=>document.querySelector('#ddaLoadStatus').textContent.includes('Loaded slow-commit.wav'));
    await wait(s=>s.preset.dda.name==='slow-commit.wav');
    check('one-shot DDA ends at silence, retains key ownership and round trips PCM in JSON');
    await page.locator('#ddaLoop').uncheck();await wait(s=>!s.preset.dda.loop);
    await page.locator('#ddaSpeed').focus();await page.keyboard.press('End');await wait(s=>s.preset.dda.speed===4);
    await page.keyboard.down(c4);await wait(s=>s.voices.length===1);
    await wait(s=>s.dda.voices.some(v=>v.ended));await silent();
    state=await read();assert.equal(state.voices.length,1);assert.equal(state.registers[state.voices[0].channel][4]&128,0);
    await page.keyboard.up(c4);await wait(s=>s.voices.length===0);
    const ddaDownload=page.waitForEvent('download');await page.locator('#savePreset').click();
    const ddaSaved=JSON.parse(await fs.readFile(await(await ddaDownload).path(),'utf8'));
    assert.equal(ddaSaved.version,3);const dac=Buffer.from(ddaSaved.dda.data,'base64');
    assert(dac.length>0&&dac.every(value=>value<=31));assert(Buffer.byteLength(JSON.stringify(ddaSaved))>65536,'PCM preset exceeds old 64 KiB limit');
    await page.locator('#copyCode').click();assert.match(await page.locator('#codeOutput').inputValue(),/DDA|dda/);
    await page.locator('#resetPreset').click();await wait(s=>s.preset.source==='wave');
    await page.locator('#presetFileInput').setInputFiles({name:'dda-v3.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(ddaSaved))});
    state=await wait(s=>s.preset.source==='dda'&&s.dda.samples===dac.length);assert.equal(state.preset.dda.speed,4);
    await page.keyboard.down(c4);await wait(s=>s.voices.length===1);await page.locator('#stopAudio').click();
    await wait(s=>s.voices.length===0);await silent();await page.keyboard.up(c4);
    if(config.screenshots)await page.screenshot({path:path.join(config.screenshots,`${name}-dda-1180.png`),fullPage:true});
    check('VGM import saves actual loudest Wave/PCM presets with exact data and source bytes, independently of the reversible list option');
    const beforeImport=await exportProject(page),priorPaths=new Set(beforeImport.project.files.keys());
    const beforeImportPreset=(await read()).preset,originalSelection=await page.locator('#hucFilesSelected').textContent(),originalMode=await page.locator('#synthInputSection').getAttribute('data-input-mode');
    const importBytes=makePcmVolumeVariantsVgm();
    await page.locator('#vgmKeepLoudestPcm').check();
    await page.locator('#vgmFileInput').setInputFiles({name:'volume-variants.vgm',mimeType:'application/octet-stream',buffer:importBytes});
    await page.waitForFunction(()=>document.querySelector('#vgmFileName').textContent==='volume-variants.vgm'&&document.querySelector('#vgmLibrary').dataset.loading==='false');
    assert.match(await page.locator('#vgmStatus').textContent(),/6 preset\(s\) saved to \/presets\/volume-variants/);
    assert.equal(await page.locator('[data-vgm-voice]').count(),6);
    assert.deepEqual((await read()).preset,beforeImportPreset);assert.equal(await page.locator('#hucFilesSelected').textContent(),originalSelection);assert.equal(await page.locator('#synthInputSection').getAttribute('data-input-mode'),originalMode);
    assert.equal(await page.locator('#hucSongSelect').inputValue(),'/vgm/volume-variants.vgm');
    const groupedProject=await exportProject(page),added=presetEntries(groupedProject.project).filter(([file])=>!priorPaths.has(file));
    assert.equal(added.length,6);assert(added.every(([file])=>file.startsWith('presets/volume-variants/')));
    assert.deepEqual(Buffer.from(groupedProject.project.files.get('vgm/volume-variants.vgm')),importBytes);
    const sounds=added.map(([file,bytes])=>({file,preset:JSON.parse(Buffer.from(bytes).toString('utf8'))})),pcmSounds=sounds.filter(x=>x.preset.source==='dda'),waveSounds=sounds.filter(x=>x.preset.source==='wave');
    assert.equal(pcmSounds.length,3);assert.equal(waveSounds.length,3);
    for(const {preset}of pcmSounds){assert.equal(preset.volume,27);assert.deepEqual(Buffer.from(preset.dda.data,'base64'),Buffer.from(streamPcm.map(value=>value&31)));assert.equal(preset.envelope.enabled,false);}
    assert.deepEqual(pcmSounds.map(x=>[x.preset.pan.left,x.preset.pan.right,x.preset.dda.sampleRate]).sort(),[[12,11,7000],[12,11,8000],[11,13,7000]].sort());
    for(const {preset}of waveSounds)assert.equal(preset.volume,24);
    assert.equal(waveSounds.filter(x=>JSON.stringify(x.preset.wave)===JSON.stringify(vgmWave)).length,2);
    assert.equal(waveSounds.filter(x=>JSON.stringify(x.preset.wave)===JSON.stringify(secondWave)).length,1);
    await page.locator('#vgmKeepLoudestPcm').uncheck();
    const rawViewProject=await exportProject(page);assert.deepEqual(presetEntries(rawViewProject.project),presetEntries(groupedProject.project),'changing the list option never changes saved preset data');
    // Repeat with the visible grouping option Off: disk presets still use the
    // requested loudest policy and preserve every earlier file byte-for-byte.
    await page.locator('#vgmFileInput').setInputFiles({name:'volume-variants.vgm',mimeType:'application/octet-stream',buffer:importBytes});
    await page.waitForFunction(()=>document.querySelector('#vgmLibrary').dataset.loading==='false'&&/\/presets\/volume-variants \(2\)/.test(document.querySelector('#vgmStatus').textContent));
    const repeated=await exportProject(page);
    for(const [file,bytes]of groupedProject.project.files){
      // The recovery manifest lists saved text files, so importing six new
      // presets legitimately extends it. Existing user-file bytes stay exact.
      if(file==='huc6280-synth.project.json'){
        const before=JSON.parse(Buffer.from(bytes).toString('utf8')),after=JSON.parse(Buffer.from(repeated.project.files.get(file)).toString('utf8'));
        const beforePaths=before.workingDelta.savedTextPaths,afterPaths=after.workingDelta.savedTextPaths;
        assert(beforePaths.every(path=>afterPaths.includes(path)),'manifest retains prior saved text paths');
        assert.equal(afterPaths.length-beforePaths.length,6,'manifest records the six new preset files');
        before.workingDelta.savedTextPaths=afterPaths;assert.deepEqual(after,before,'only saved text inventory changes');
      }else assert.deepEqual(repeated.project.files.get(file),bytes,'repeat import keeps '+file);
    }
    const repeatedPresets=presetEntries(repeated.project).filter(([file])=>!groupedProject.project.files.has(file));
    assert.equal(repeatedPresets.length,6);assert(repeatedPresets.every(([file])=>file.startsWith('presets/volume-variants (2)/')));
    assert.deepEqual(repeatedPresets.map(([,bytes])=>JSON.parse(Buffer.from(bytes).toString('utf8'))),added.map(([,bytes])=>JSON.parse(Buffer.from(bytes).toString('utf8'))));
    assert.deepEqual(Buffer.from(repeated.project.files.get('vgm/volume-variants (2).vgm')),importBytes);
    check('optional loudest PCM grouping preserves different pan/rates and never changes a held sound');
    assert.equal(await page.locator('[data-vgm-voice]').count(),9);
    await page.locator('[data-vgm-filter="pcm"]').click();assert.equal(await page.locator('[data-vgm-voice]').count(),5);
    await page.locator('[data-vgm-voice="1"]').click();state=await wait(s=>s.preset.source==='dda'&&s.preset.volume===12);
    await page.keyboard.down(c4);state=await wait(s=>s.voices.length===1);await sound();const quietOwner=state.voices[0].id;
    await page.locator('#vgmKeepLoudestPcm').check();
    assert.equal(await page.locator('[data-vgm-voice]').count(),3);
    assert.equal(await page.locator('[data-vgm-filter="pcm"]').textContent(),'PCM (3)');
    assert.equal(await page.locator('[data-vgm-voice="1"]').count(),0);
    assert.equal(await page.locator('[data-vgm-voice="2"]').count(),1);
    assert.match(await page.locator('[data-vgm-voice="2"] small').textContent(),/level 27\/31.*3 volume variants grouped/);
    assert.equal(await page.locator('[data-vgm-voice][aria-pressed="true"]').count(),0,'hidden quiet selection does not move to the loud representative');
    state=await read();assert.equal(state.preset.volume,12);assert.equal(state.voices[0].id,quietOwner);await sound();
    assert(await page.locator('#vgmKeepLoudestPcm').evaluate(node=>node.ownerDocument.activeElement!==node));
    const otherKey=keys.find(key=>key!==c4);await page.keyboard.down(otherKey);await wait(s=>s.voices.length===2);
    await page.keyboard.up(otherKey);await wait(s=>s.voices.length===1);
    await page.locator('#vgmKeepLoudestPcm').uncheck();assert.equal(await page.locator('[data-vgm-voice]').count(),5);
    state=await read();assert.equal(state.preset.volume,12);assert.equal(state.voices[0].id,quietOwner);
    await page.locator('#vgmKeepLoudestPcm').check();await page.keyboard.up(c4);await wait(s=>s.voices.length===0);await silent();
    await page.locator('[data-vgm-voice="2"]').click();state=await wait(s=>s.preset.volume===27&&s.preset.dda.sampleRate===7000);
    assert.deepEqual(state.preset.pan,{left:12,right:11});
    const loudDownload=page.waitForEvent('download');await page.locator('#savePreset').click();
    const loudSaved=JSON.parse(await fs.readFile(await(await loudDownload).path(),'utf8'));
    assert.equal(loudSaved.volume,27);assert.deepEqual(Buffer.from(loudSaved.dda.data,'base64'),Buffer.from(streamPcm.map(value=>value&31)));
    await page.locator('#vgmKeepLoudestPcm').uncheck();assert.equal(await page.locator('[data-vgm-voice="2"]').getAttribute('aria-pressed'),'true');
    await page.locator('#vgmKeepLoudestPcm').check();assert.equal(await page.locator('[data-vgm-voice="2"]').getAttribute('aria-pressed'),'true');
    check('Wave channel levels 23 and 24 group to 24 while different waveform and pan remain separate');
    await page.locator('#vgmKeepLoudestPcm').uncheck();
    await page.locator('[data-vgm-filter="wave"]').click();assert.equal(await page.locator('[data-vgm-voice]').count(),4);
    await page.locator('[data-vgm-voice="6"]').click();state=await wait(s=>s.preset.source==='wave'&&s.preset.volume===23);
    assert.deepEqual(state.preset.wave,vgmWave);
    await page.keyboard.down(c4);state=await wait(s=>s.voices.length===1);await sound();const waveQuietOwner=state.voices[0].id;
    await page.locator('#vgmKeepLoudestPcm').check();assert.equal(await page.locator('[data-vgm-voice]').count(),3);
    assert.equal(await page.locator('[data-vgm-voice="6"]').count(),0);
    assert.match(await page.locator('[data-vgm-voice="7"] small').textContent(),/level 24\/31.*2 volume variants grouped/);
    assert.equal(await page.locator('[data-vgm-voice][aria-pressed="true"]').count(),0);
    state=await read();assert.equal(state.preset.volume,23);assert.equal(state.voices[0].id,waveQuietOwner);await sound();
    await page.locator('#vgmKeepLoudestPcm').uncheck();assert.equal(await page.locator('[data-vgm-voice]').count(),4);
    assert.equal((await read()).voices[0].id,waveQuietOwner);
    await page.locator('#vgmKeepLoudestPcm').check();await page.keyboard.up(c4);await wait(s=>s.voices.length===0);await silent();
    await page.locator('[data-vgm-voice="7"]').click();state=await wait(s=>s.preset.source==='wave'&&s.preset.volume===24);
    assert.deepEqual(state.preset.wave,vgmWave);assert.deepEqual(state.preset.pan,{left:15,right:15});
    const waveLoudDownload=page.waitForEvent('download');await page.locator('#savePreset').click();
    const waveLoudSaved=JSON.parse(await fs.readFile(await(await waveLoudDownload).path(),'utf8'));
    assert.equal(waveLoudSaved.volume,24);assert.deepEqual(waveLoudSaved.wave,vgmWave);
    await page.locator('#vgmKeepLoudestPcm').uncheck();assert.equal(await page.locator('[data-vgm-voice="7"]').getAttribute('aria-pressed'),'true');
    await page.locator('#vgmKeepLoudestPcm').check();assert.equal(await page.locator('[data-vgm-voice="7"]').getAttribute('aria-pressed'),'true');
    check('loudest PCM preference applies to the next file and its reversible view fits a narrow screen');
    await page.locator('#vgmFileInput').setInputFiles({name:'volume-variants.vgz',mimeType:'application/gzip',buffer:gzipSync(makePcmVolumeVariantsVgm())});
    await page.waitForFunction(()=>document.querySelector('#vgmFileName').textContent==='volume-variants.vgz');
    assert.equal(await page.locator('[data-vgm-voice]').count(),6);assert.equal((await read()).preset.volume,24);
    await page.locator('[data-vgm-filter="wave"]').click();
    await page.setViewportSize({width:390,height:844});await page.waitForTimeout(120);
    assert.equal(await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth)),0);
    if(config.screenshots)await page.screenshot({path:path.join(config.screenshots,`${name}-loudest-pcm-390.png`),fullPage:true});
    await page.setViewportSize({width:1180,height:1000});await page.waitForTimeout(120);
    if(config.screenshots)await page.screenshot({path:path.join(config.screenshots,`${name}-loudest-pcm-1180.png`),fullPage:true});
    await page.locator('#vgmKeepLoudestPcm').uncheck();
    await page.locator('#resetPreset').click();await wait(s=>s.preset.source==='wave');
    check('Stop, octave, focused controls, spectrum and narrow layout');
    await page.locator('#stopAudio').click();await wait(s=>s.voices.length===0);await silent();
    await page.locator('#octaveUp').click();assert.equal((await page.locator('#octaveValue').textContent()).trim(),'+1');
    await page.locator('#lfoEnabled').focus();await page.keyboard.down(keys[0]);await wait(s=>s.voices.length===1);await page.keyboard.up(keys[0]);await silent();
    await page.keyboard.down(keys[0]);await wait(s=>s.voices.length===1);
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await wait(s=>s.voices.length===0);await silent();await page.keyboard.up(keys[0]);
    await page.locator('[data-visual-mode="spectrum"]').click();
    assert.equal(await page.locator('[data-visual-mode="spectrum"]').getAttribute('aria-pressed'),'true');
    await page.setViewportSize({width:390,height:844});await page.waitForTimeout(120);
    await page.locator('#vgmFileInput').setInputFiles({name:'mobile.vgm',mimeType:'application/octet-stream',buffer:makeVgm()});
    await page.waitForFunction(()=>document.querySelectorAll('[data-vgm-voice]').length===3);
    await page.locator('#presetFileInput').setInputFiles({name:'mobile-dda.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(ddaSaved))});
    await wait(s=>s.preset.source==='dda'&&s.dda.samples===dac.length);
    assert.equal(await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth)),0);
    if(config.screenshots) {await fs.mkdir(config.screenshots,{recursive:true});await page.screenshot({path:path.join(config.screenshots,`${name}-390.png`),fullPage:true});}
    await page.setViewportSize({width:1180,height:1000});await page.locator('#resetPreset').click();await wait(s=>!s.preset.lfo.enabled);
    if(config.screenshots) await page.screenshot({path:path.join(config.screenshots,`${name}-1180.png`),fullPage:true});
    check('Saved HES trace plays, pauses, and stops in the normal reference player');
    await page.selectOption('#hucSongSelect','/vgm/probe-hes-4-2s.vgm');
    await page.click('#hucSongPlayButton');
    await page.waitForFunction(()=>document.querySelector('#hucSongPlayer').dataset.state==='playing'&&Number(document.querySelector('#hucSongPlayer').dataset.positionFrames)>0);
    await page.click('#hucSongPlayButton');
    await page.waitForSelector('#hucSongPlayer[data-state="paused"]');
    await page.click('#hucSongStopButton');
    await page.waitForSelector('#hucSongPlayer[data-state="stopped"]');
    check('HES timer DDA survives irregular waits and plays from the keyboard at C4');
    await page.click('#synthMenuButton');await page.click('#loadHes');
    await page.setInputFiles('#hesInput',{name:'timer.hes',mimeType:'application/octet-stream',buffer:Buffer.from(counter(0))});
    await page.waitForFunction(()=>!document.querySelector('#hesCapture').disabled&&document.querySelector('#hesSeconds').value==='60');
    await page.fill('#hesSeconds','1');
    await page.click('#hesCapture');
    await page.waitForFunction(()=>document.querySelector('#hucSongSelect').value==='/vgm/timer-hes-0-1s.vgm');
    assert.match(await page.locator('[data-vgm-voice] small').textContent(),/HES DDA capture/);
    await page.locator('[data-vgm-voice]').click();
    state=await wait(s=>s.preset.source==='dda'&&s.preset.dda.sampleRate===44100);
    assert.equal(state.dda.samples,44100);
    assert.equal(state.preset.dda.loop,false);
    await page.click('#ddaZoomIn');
    assert.equal(await page.textContent('#ddaVisible'),'11025–33074 / 44100');
    await page.click('#ddaZoomFit');
    await page.keyboard.down(c4);await wait(s=>s.voices.length===1);await sound();
    const head='.huc-dda-head:not([hidden])';
    const firstHead=await page.waitForSelector(head,{state:'attached',timeout:2000});
    const left=await firstHead.evaluate(el=>el.style.left);
    await page.waitForFunction(({head,left})=>[...document.querySelectorAll(head)].some(el=>el.style.left!==left),{head,left},{timeout:2000});
    await page.keyboard.up(c4);await silent();
    await page.waitForSelector(head,{state:'detached',timeout:2000});
    check('HES DDA mix changes yield separate playable level and pan presets');
    await page.click('#synthMenuButton');await page.click('#loadHes');
    await page.setInputFiles('#hesInput',{name:'mix.hes',mimeType:'application/octet-stream',buffer:Buffer.from(mixCounter())});
    await page.waitForFunction(()=>!document.querySelector('#hesCapture').disabled&&document.querySelector('#hesSeconds').value==='60');
    await page.fill('#hesSeconds','1');
    await page.click('#hesCapture');
    await page.waitForFunction(()=>document.querySelector('#hucSongSelect').value==='/vgm/mix-hes-0-1s.vgm');
    const parts=page.locator('[data-vgm-voice]');
    assert.equal(await parts.count(),3);
    assert.match(await parts.last().textContent(),/level 24\/31 · Pan L15 \/ R8/);
    await parts.last().click();
    state=await wait(s=>s.preset.volume===24&&s.preset.pan.right===8);
    assert.equal(state.dda.samples,15033);
    await page.keyboard.down(c4);await wait(s=>s.voices.length===1);await sound();
    await page.keyboard.up(c4);await silent();
    check('Trim, draw, save and undo an extracted HES sample without modifying the library');
    const saveEditedPcm=async()=>{
      const download=page.waitForEvent('download');await page.click('#savePreset');
      const file=await (await download).path();
      return Buffer.from(JSON.parse(await fs.readFile(file,'utf8')).dda.data,'base64');
    };
    const originalPcm=await saveEditedPcm();
    await page.click('[data-stepper-for="ddaStart"][data-stepper-delta="1"]');
    await page.click('[data-stepper-for="ddaEnd"][data-stepper-delta="-1"]');
    check('DDA preview loops a movable selection independently of the saved PCM and keyboard');
    await page.click('#ddaPreviewLoop');
    await page.click('#ddaPreview');
    await wait(s=>s.voices.length===1);
    await sound();
    await page.click('[data-stepper-for="ddaStart"][data-stepper-delta="1"]');
    await page.waitForTimeout(450);
    await sound();
    await page.click('#ddaPreview');
    await silent();
    await page.click('#ddaPreviewLoop');
    await page.click('#ddaPreview');
    await page.waitForFunction(()=>document.querySelector('#ddaPreview').getAttribute('aria-pressed')==='false');
    await silent();
    assert.deepEqual(await saveEditedPcm(),originalPcm);
    await page.click('[data-stepper-for="ddaStart"][data-stepper-delta="-1"]');
    await page.click('#ddaPreviewLoop');
    await page.click('#ddaPreview');await sound();
    await page.click('#mixerChipTab');await silent();
    await page.click('#huc6280ChipTab');
    await page.click('#ddaPreview');await sound();
    await page.click('#ddaTrim');await silent();
    state=await wait(s=>s.dda.samples===15031);
    const trimmed=await saveEditedPcm();
    assert.deepEqual(trimmed,originalPcm.subarray(1,-1));
    await page.click('#ddaDraw');
    await page.locator('#ddaCanvas').scrollIntoViewIfNeeded();
    const bounds=await page.locator('#ddaCanvas').boundingBox();
    await page.mouse.move(bounds.x+20,bounds.y+12);await page.mouse.down();
    await page.mouse.move(bounds.x+80,bounds.y+70,{steps:4});
    await page.mouse.up();
    const painted=await saveEditedPcm();
    assert.equal(painted[0],31);
    assert(!painted.equals(trimmed));
    await page.click('#ddaUndo');
    assert.deepEqual(await saveEditedPcm(),trimmed);
    await page.keyboard.down(c4);await wait(s=>s.voices.length===1);await sound();
    await page.keyboard.up(c4);await silent();
    await parts.last().click();await wait(s=>s.dda.samples===15033);
    assert.deepEqual(await saveEditedPcm(),originalPcm);
    check('Save and download the same DDA selection, reopen the Cassette WAV in MSM5205');
    await page.click('[data-stepper-for="ddaStart"][data-stepper-delta="1"]');
    await page.click('[data-stepper-for="ddaEnd"][data-stepper-delta="-1"]');
    const pendingWav=page.waitForEvent('download');
    await page.click('#ddaDownloadWav');
    const wavDownload=await pendingWav, wav=await fs.readFile(await wavDownload.path());
    const wavPath='samples/'+wavDownload.suggestedFilename();
    assert.equal(wav.length,44+trimmed.length*2);
    assert.equal(wav.readUInt32LE(24),44100);
    for(let i=0;i<trimmed.length;i++)assert.equal(wav.readInt16LE(44+i*2),(trimmed[i]-16)*2048);
    await page.click('#ddaSaveWav');
    await page.waitForFunction(path=>[...document.querySelector('#msmSampleSelect').options].some(option=>option.value==='/'+path),wavPath);
    assert.deepEqual(await saveEditedPcm(),originalPcm);
    const savedWav=await exportProject(page);
    assert.deepEqual(Buffer.from(savedWav.project.files.get(wavPath)),wav);
    check('DDA reloads a saved WAV at source rate without applying Speed twice');
    await page.click('[data-stepper-for="ddaSpeed"][data-stepper-delta="1"]');
    await wait(s=>s.preset.dda.speed!==1);
    await page.selectOption('#ddaSampleSelect','/'+wavPath);
    assert.deepEqual(await saveEditedPcm(),originalPcm);
    await page.click('#ddaLoadSample');
    await wait(s=>s.dda.samples===15031&&s.preset.dda.sampleRate===44100&&s.preset.dda.speed===1);
    assert.deepEqual(await saveEditedPcm(),trimmed);
    await page.click('#msm5205ChipTab');
    await page.selectOption('#msmSampleSelect','/'+wavPath);
    await page.click('#msmLoadSample');
    await page.waitForFunction(name=>document.querySelector('#msmSampleInfo').textContent.includes(name),wavDownload.suggestedFilename());
    {
      check('MSM5205 WAV overlay, zoom, range playback, RAM trim and undo');
      await page.click('#msmCompare');
      assert.equal(await page.getAttribute('#msmCompare','aria-pressed'),'true');
      const msmFrames=Number(await page.getAttribute('#msmRangeInfo','data-end'));
      await page.click('#msmZoomIn');
      await page.locator('#msmSampleWave').scrollIntoViewIfNeeded();
      const box=await page.locator('#msmSampleWave').boundingBox();
      await page.mouse.move(box.x+box.width*.3,box.y+60);await page.mouse.down();
      await page.mouse.move(box.x+box.width*.7,box.y+60);await page.mouse.up();
      const bounds=await page.locator('#msmRangeInfo').evaluate(node=>[Number(node.dataset.start),Number(node.dataset.end)]);
      const length=bounds[1]-bounds[0];
      assert(bounds[0]>0&&length>0&&length<msmFrames/2);
      await page.click('#msmFocus');
      await page.click('#msmPlay');
      await page.waitForFunction(()=>['playing','ended'].includes(document.querySelector('#msmSourceState').dataset.sourceState));
      check('MSM5205 selection downloads and paired ADPCM settings survive Cassette export and import');
      await page.click('#msmStop');
      await page.locator('#msmRate').press('Home');
      await page.check('#msmLoop');
      const downloadRange=async selector=>{
        const pending=page.waitForEvent('download');
        await page.click(selector);
        const file=await pending;
        return fs.readFile(await file.path());
      };
      const raw=await downloadRange('#msmRaw'),decoded=await downloadRange('#msmWav');
      assert.equal(raw.length,Math.ceil(length/2));
      assert.equal(decoded.length,44+2*length);
      assert.equal(decoded.readUInt32LE(24),2000);
      await page.click('#msmSaveRange');
      await page.waitForFunction(()=>document.querySelector('#msmSampleSelect').value.endsWith('.adpcm'));
      const clip=await page.inputValue('#msmSampleSelect');
      const cassette=await exportProject(page);
      assert.deepEqual(Buffer.from(cassette.project.files.get(clip.slice(1))),raw);
      const metadata=JSON.parse(Buffer.from(cassette.project.files.get(clip.slice(1)+'.json')).toString());
      const {crc32}=await import(pathToFileURL(path.join(__dirname,'../docs/vgm_analyzer/stored_zip.js')).href);
      assert.deepEqual(metadata,{crc32:crc32(raw),format:'tetorica-msm5205-v1',frames:length,rate:0,loop:true});
      await page.click('#msmTrim');
      await page.waitForFunction(n=>Number(document.querySelector('#msmSourceState').dataset.assetFrames)===n,length);
      assert.equal(await page.getAttribute('#msmSourceState','data-asset-bytes'),String(Math.ceil(length/2)));
      await page.click('#msmUndo');
      await page.waitForFunction(n=>Number(document.querySelector('#msmSourceState').dataset.assetFrames)===n,msmFrames);
      assert(await page.isVisible('#msmCompare'));
      await page.locator('#hucProjectFileInput').setInputFiles({name:'msm.zip',mimeType:'application/zip',buffer:cassette.bytes});
      await page.waitForFunction(()=>/project imported/i.test(document.querySelector('#hucFilesStatus').textContent));
      await page.click('#msm5205ChipTab');
      await page.locator('#msmRate').press('End');
      await page.uncheck('#msmLoop');
      await page.selectOption('#msmSampleSelect',clip);
      await page.click('#msmLoadSample');
      await page.waitForFunction(n=>Number(document.querySelector('#msmSourceState').dataset.assetFrames)===n,length);
      assert.equal(await page.textContent('#msmRate'),'0');
      assert(await page.isChecked('#msmLoop'));
      assert.deepEqual(await downloadRange('#msmWav'),decoded);
      await page.locator('#msmRate').press('End');
      await page.uncheck('#msmLoop');
      await page.selectOption('#msmSampleFormat','wav');
      await page.click('#huc6280ChipTab');
      if(!await page.isVisible('#hucFilesPanel'))await page.click('#hucFilesToggle');
      const entry=page.locator('#hucFilesTree button[data-file-path="'+clip+'"]');
      if(!await entry.isVisible())await page.click('#hucFilesTree summary[data-file-path="/samples"]');
      await entry.click();
      await page.waitForSelector('#msm5205ChipTab[aria-selected="true"]');
      await page.waitForSelector('#msmSourceState[data-default-rate="0"][data-default-loop="true"]');
      assert.equal(await page.inputValue('#msmSampleFormat'),'adpcm');
      assert.equal(await page.getAttribute('#msmSourceState','data-asset-path'),clip);
      assert.notEqual(await page.getAttribute('#msmSourceState','data-source-state'),'playing');
      assert.deepEqual(await downloadRange('#msmWav'),decoded);
    }

    assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);assert.deepEqual(external,[]);assert(await page.evaluate(()=>window.audit.mutes.every(mute=>mute.gain.value===0)));
    return {engine:name,ok:true,checks,heldWaveEdits,physicalOutputMuted:true,listeningPerformed:false,errors,failed,external,sample:await page.evaluate(()=>window.audit.sample())};
  }catch(error) {throw new Error(`${name} (${stage}): ${error.message}`,{cause:error});}
  finally {await browser.close();}
}

const server=http.createServer(async(req,res)=>{
  try {
    const file=path.resolve(config.root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
    if(!file.startsWith(config.root+path.sep)) {res.writeHead(403);res.end();return;}
    const data=await fs.readFile(file);res.writeHead(200,{'content-type':mime[path.extname(file)]??'application/octet-stream','cache-control':'no-store'});res.end(data);
  }catch {res.writeHead(404);res.end();}
});
(async()=>{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  try {
    const origin=`http://127.0.0.1:${server.address().port}`,results=[];
    for(const [name,engine]of[['chromium',chromium],['webkit',webkit]]) results.push(await checkEngine(name,engine,origin));
    await fs.mkdir(path.dirname(config.out),{recursive:true});await fs.writeFile(config.out,JSON.stringify({entry:config.entry,results},null,2)+'\n');
    console.log(`HuC6280 Synth browser checks passed: ${config.out}`);
  }finally {await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
