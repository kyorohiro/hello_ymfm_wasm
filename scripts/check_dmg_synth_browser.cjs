// Exercise the real standalone page, AudioWorklet and WASM in both engines.
// Measure the node actually connected to destination, then mute that connection
// so browser validation never plays notes through the user's speakers.
const {chromium, webkit} = require('playwright');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const {gzipSync} = require('node:zlib');

// Self-authored register writes; no game recordings or copyrighted fixtures.
const vgmWave = Array.from({length:32}, (_,index) => index % 16);
const vgmWrite = (register,value) => [0xb3,register,value];
function vgmBytes(commands, gameboy = true) {
  const bytes = Buffer.alloc(256+commands.length);
  bytes.write('Vgm '); bytes.writeUInt32LE(bytes.length-4,4);
  bytes.writeUInt32LE(0x171,8); bytes.writeUInt32LE(0xcc,0x34);
  bytes.writeUInt32LE(gameboy ? 4194304 : 0,0x80); bytes.set(commands,256);
  return bytes;
}
function makeInstrumentVgm({gameboy = true} = {}) {
  const write = vgmWrite, wait = [0x61,0xe8,0x03];
  const commands = [
    ...write(22,0x80), ...write(20,0x77), ...write(21,0xff),
    ...write(0,0x29), ...write(1,0x80), ...write(2,0xa0), ...write(3,0x34), ...write(4,0x86), ...wait,
    ...write(6,0x40), ...write(7,0x90), ...write(8,0x34), ...write(9,0x86), ...wait,
    ...write(9,0x86), ...wait,
    ...vgmWave.filter((_,index) => index % 2 === 0).flatMap((value,index) => write(0x20+index,(value<<4)|vgmWave[index*2+1])),
    ...write(10,0x80), ...write(11,0), ...write(12,0x40), ...write(13,0x34), ...write(14,0x86), ...wait,
    ...write(16,0), ...write(17,0xb0), ...write(18,0x4b), ...write(19,0x80), ...wait, 0x66,
  ];
  return vgmBytes(commands,gameboy);
}
function makePagedInstrumentVgm() {
  const commands=[...vgmWrite(22,0x80),...vgmWrite(20,0x77),...vgmWrite(21,0xff)];
  for(let index=0;index<30;index++) commands.push(
    ...vgmWrite(6,(index%4)<<6),...vgmWrite(7,(1+Math.floor(index/4))<<4),
    ...vgmWrite(8,0x34),...vgmWrite(9,0x86),0x61,0xe8,0x03);
  commands.push(0x66);return vgmBytes(commands);
}

const config = {
  root:path.resolve(__dirname, '../docs'), entry:'/synth-dmg/index.html',
  out:'/private/tmp/tetorica-dmg-synth-browser.json', screenshots:null,
};
for (let i = 2; i < process.argv.length; i++) {
  const key = process.argv[i].replace(/^--/, '');
  assert(['root','entry','out','screenshots'].includes(key), 'Usage: --root DIR --entry /index.html --out REPORT [--screenshots DIR]');
  const value = process.argv[++i]; assert(value, `Missing --${key} value`);
  config[key] = key === 'entry' ? value : path.resolve(value);
}
const mime = {'.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css',
  '.wasm':'application/wasm', '.json':'application/json', '.png':'image/png', '.webp':'image/webp', '.svg':'image/svg+xml'};

async function runEngine(name, engine, origin) {
  const browser = await engine.launch({headless:true,args:name==='chromium'?['--mute-audio']:[]});
  let page, stage = 'startup';
  let initialWasmSeen = false, releaseInitialWasm;
  const initialWasmGate = new Promise(resolve => {releaseInitialWasm = resolve;});
  const errors = [], missing = [], external = [];
  let legacyRedirect = false;
  const check = text => {stage = text; console.log(`CHECK ${name}: ${text}`);};
  try {
    page = await browser.newPage({acceptDownloads:true, viewport:{width:1180,height:940}});
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {if (response.status() >= 400) missing.push({url:response.url(), status:response.status()});});
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.protocol === 'data:' || url.protocol === 'blob:' || url.origin === origin) {
        if (!initialWasmSeen && url.pathname.endsWith('/gameboy_apu_wasm.wasm')) {
          initialWasmSeen = true; await initialWasmGate;
        }
        return route.continue();
      }
      external.push(url.href); return route.abort();
    });
    await page.addInitScript(() => {
      window.audit = {contexts:[], worklets:[], analysers:[], outgoing:[], nextId:0};
      const Context = window.AudioContext ?? window.webkitAudioContext;
      const Node = window.AudioWorkletNode, connect = AudioNode.prototype.connect;
      const AuditedContext = class extends Context {
        constructor(...args) {super(...args); window.audit.contexts.push(this);}
      };
      window.AudioContext = AuditedContext;
      if (window.webkitAudioContext) window.webkitAudioContext = AuditedContext;
      AudioNode.prototype.connect = function(destination, ...args) {
        if (destination === this.context.destination) {
          const analyser = this.context.createAnalyser(); analyser.fftSize = 4096;
          const mute = this.context.createGain(); mute.gain.value = 0;
          window.audit.analysers.push(analyser);
          connect.call(this, analyser); connect.call(analyser, mute); connect.call(mute, destination);
          return destination;
        }
        return connect.call(this, destination, ...args);
      };
      window.AudioWorkletNode = class extends Node {
        constructor(...args) {super(...args); window.audit.worklets.push(this);}
      };
      const post = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function(data, ...args) {
        if (data?.method) window.audit.outgoing.push({method:data.method, args:data.args});
        return post.call(this, data, ...args);
      };
      window.audit.read = () => new Promise((resolve, reject) => {
        const node = window.audit.worklets.at(-1), id = --window.audit.nextId;
        if (!node) {reject(new Error('No Game Boy worklet')); return;}
        const timer = setTimeout(() => {node.port.removeEventListener('message', receive); reject(new Error('Audit read timed out'));}, 5000);
        function receive({data}) {
          if (data.id !== id) return;
          clearTimeout(timer); node.port.removeEventListener('message', receive);
          if (data.error) reject(new Error(data.error)); else resolve(data.value);
        }
        node.port.addEventListener('message', receive); node.port.start();
        node.port.postMessage({id, method:'read', args:[]});
      });
      window.audit.sample = () => {
        const analyser = window.audit.analysers.at(-1);
        if (!analyser) return {rms:0, peak:0, finite:true};
        const values = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(values);
        const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
        let square = 0, peak = 0;
        for (const value of values) {square += (value - mean) ** 2; peak = Math.max(peak, Math.abs(value));}
        return {rms:Math.sqrt(square / values.length), peak, mean, finite:values.every(Number.isFinite)};
      };
    });
    const inspect = () => page.evaluate(() => window.audit.read());
    const waitState = async (predicate, message = 'Instrument state did not settle') => {
      let last;
      for (let attempt = 0; attempt < 100; attempt++) {
        last = await inspect(); if (predicate(last)) return last;
        await page.waitForTimeout(25);
      }
      throw new Error(`${message}: ${JSON.stringify(last)}`);
    };
    const sound = () => page.waitForFunction(() => {
      const value = window.audit.sample(); return value.finite && value.rms > .0001;
    });
    const silent = () => page.waitForFunction(() => window.audit.sample().rms < .000001);
    const stepButton = (selector, delta) => page.locator(`[data-stepper-for="${selector.replace(/^#/, '')}"][data-stepper-delta="${delta}"]`);
    const number = async (selector, value) => {
      for (let attempt = 0; attempt < 32; attempt++) {
        const current = Number(await page.locator(selector).textContent());
        assert(Number.isInteger(current), `${selector} has a numeric display`);
        if (current === value) return;
        const delta = current < value ? 1 : -1;
        await stepButton(selector, delta).click();
        await page.waitForFunction(({selector,next}) => Number(document.querySelector(selector).textContent) === next, {selector,next:current+delta});
      }
      assert.fail(`${selector} did not reach ${value}`);
    };
    const choiceButton = (selector, value) => page.locator(`[data-choice-for="${selector.replace(/^#/, '')}"][data-choice-value="${String(value)}"]`);
    const choose = async (selector, value) => {
      // Use an actual pointer click: synthetic change/selectOption cannot
      // establish that native type-ahead no longer consumes performance keys.
      const button = choiceButton(selector, value);
      await button.click();
      assert.equal(await button.getAttribute('aria-checked'),'true');
      assert.equal(await page.evaluate(() => Boolean(document.activeElement?.matches('input:not([type=range]),select,textarea'))),false,
        'choice buttons leave the performance keyboard available');
    };
    const stop = async () => {
      await page.click('#stopAudio'); await waitState(state => state.voices.length === 0);
    };
    const setMaster = async value => {
      await page.locator('#masterVolume').evaluate((input, next) => {
        input.value = String(next); input.dispatchEvent(new Event('input', {bubbles:true}));
      }, value);
    };
    const openMenu = async selector => {
      if(await page.locator(selector).evaluate(node=>Boolean(node.closest('#synthMenu')))&&!await page.locator('#synthMenu').evaluate(node=>node.open))await page.click('#synthMenuButton');
    };
    const menuClick = async selector => {await openMenu(selector);await page.click(selector);};
    const presetPaths = () => page.locator('#dmgFilesTree button[data-file-path]').evaluateAll(nodes=>nodes.map(node=>node.dataset.filePath).filter(value=>value.startsWith('/presets/')&&value.endsWith('.dmg.json')));
    const selectFile = async filename => {
      if(await page.locator('#dmgFilesPanel').isHidden())await page.click('#dmgFilesToggle');
      for(let index=0;index<12;index++){const closed=page.locator('#dmgFilesTree details:not([open]) > summary');if(!await closed.count())break;await closed.first().click();}
      await page.locator('#dmgFilesTree button[data-file-path]').locator(`xpath=self::*[@data-file-path=${JSON.stringify(filename)}]`).click();
    };
    const importVgm = async (name,buffer,count) => {
      const before=new Set(await presetPaths());
      await page.setInputFiles('#vgmFileInput',{name,mimeType:'application/octet-stream',buffer});
      await page.waitForFunction(()=>document.querySelector('#vgmImport').dataset.loading==='false'&&/sounds? saved/.test(document.querySelector('#vgmStatus').textContent));
      let paths=[];
      for(let attempt=0;attempt<100;attempt++){paths=(await presetPaths()).filter(value=>!before.has(value));if(paths.length===count)return paths;await page.waitForTimeout(25);}
      assert.equal(paths.length,count,'all extracted sounds are saved to Files');return paths;
    };
    const pitchWheels = ['#pitchBend','#keyboardPitchBend'];
    const assertPitchUi = async value => {
      const actual=await page.evaluate(()=>({
        values:['pitchBend','keyboardPitchBend'].map(id=>Number(document.getElementById(id).value)),
        labels:['pitchValue','keyboardPitchValue'].map(id=>document.getElementById(id).textContent),
      }));
      assert.deepEqual(actual.values,[value,value]);
      const label=`${value>=0?'+':''}${value.toFixed(2)}`;
      assert.deepEqual(actual.labels,[label,label]);
    };
    const assertPitchPositions = async () => {
      const positions=await page.evaluate(()=>{
        const rect=selector=>{const value=document.querySelector(selector).getBoundingClientRect();return {left:value.left,right:value.right};};
        const monitor=document.querySelector('#pitchBend').closest('label').getBoundingClientRect();
        const keyboard=document.querySelector('#keyboardPitchBend').closest('label').getBoundingClientRect();
        return {monitorLeft:monitor.left,canvas:rect('#outputCanvas'),keyboardRight:keyboard.right,keys:rect('#keyboard')};
      });
      assert(positions.monitorLeft>=positions.canvas.right-1,'monitor Pitch is to the right of the output plot');
      assert(positions.keyboardRight<=positions.keys.left+1,'keyboard Pitch is to the left of the keys');
    };

    if (config.entry === '/synth-dmg/index.html') {
      const legacyExists = await fs.access(path.join(config.root,'synth-gameboy/index.html')).then(()=>true,()=>false);
      if (legacyExists) {
        check('legacy address redirects to DMG while preserving query and fragment');
        await page.goto(`${origin}/synth-gameboy/index.html?redirect-check=1#voiceEditor`);
        await page.waitForURL(url=>url.pathname==='/synth-dmg/index.html'&&url.search==='?redirect-check=1'&&url.hash==='#voiceEditor');
        legacyRedirect = true;
      }
    }
    check('DMG product name / supplied icon / local favicon assets');
    await page.goto(`${origin}${config.entry}`);
    assert.equal(await page.title(),'Tetorica DMG Synth');
    assert.match(await page.locator('#synthTitle').textContent(),/Tetorica\s+DMG Synth/);
    assert.equal(await page.locator('meta[name="application-name"]').getAttribute('content'),'Tetorica DMG Synth');
    await page.waitForFunction(()=>{
      const image=document.querySelector('img.product-icon');return image?.complete&&image.naturalWidth>0&&image.src.endsWith('/tetorica_dmg_synth.webp');
    });
    assert.equal(await page.locator('.gb-monogram').count(),0);
    const favicons=await page.evaluate(async()=>{
      const links=[...document.querySelectorAll('link[rel="icon"],link[rel="apple-touch-icon"]')];
      return Promise.all(links.map(async link=>{const response=await fetch(link.href);return {path:new URL(link.href).pathname,ok:response.ok,bytes:(await response.arrayBuffer()).byteLength};}));
    });
    assert.equal(favicons.length,2);for(const icon of favicons){assert(icon.path.endsWith('/tetorica_dmg_synth.webp'));assert(icon.ok&&icon.bytes>0);}
    check('lazy startup / editing without an audio device');
    await page.waitForSelector('#pulseDuty');
    assert.equal(await page.locator('.monitor-pitch input[type=range]').count(),2,'Pitch is available beside both monitor and keyboard');
    await assertPitchPositions();await assertPitchUi(0);
    assert.equal(await page.evaluate(() => window.audit.contexts.length), 0);
    assert.equal(await page.locator('#voiceEditor input[type=number]').count(), 0, 'instrument values use steppers rather than text fields');
    assert.equal(await page.locator('#voiceEditor select').count(),0,'sound choices do not use native dropdowns');
    assert.equal(await page.locator('#voiceEditor [role=radiogroup]').count(),7);
    assert.equal(await page.locator('#pulseDuty [role=radio]').count(),4);
    await number('#pulseVolume', 11); await number('#pulseVolume', 10);
    assert.equal(await page.evaluate(() => window.audit.contexts.length), 0, 'stepping a value does not start audio');
    await choose('#pulseDuty', .25);
    assert.equal(await page.locator('#instrumentName').isVisible(),false);
    await openMenu('#instrumentName');
    await page.fill('#instrumentName', 'DMG browser audit'); await page.press('#instrumentName', 'Enter');
    assert.equal(await page.evaluate(() => window.audit.contexts.length), 0);
    check('Menu VGM import saves source and all extracted presets without starting audio or replacing the edited instrument');
    const beforeInitial=new Set(await presetPaths()),vgmChooser=page.waitForEvent('filechooser');await menuClick('#loadVgm');
    await (await vgmChooser).setFiles({name:'self-authored-gameboy.vgm',mimeType:'application/octet-stream',buffer:makeInstrumentVgm()});
    await page.waitForFunction(()=>document.querySelector('#vgmImport').dataset.loading==='false'&&/4 sounds saved/.test(document.querySelector('#vgmStatus').textContent));
    assert.equal((await presetPaths()).filter(value=>!beforeInitial.has(value)).length,4);
    assert.equal(await page.locator('#vgmVoices').count(),0,'the redundant voice-button library is removed');
    assert.equal(await page.evaluate(() => window.audit.contexts.length),0);
    assert.equal(await page.locator('#instrumentName').inputValue(),'DMG browser audit');
    assert.equal(await choiceButton('#pulseDuty',.25).getAttribute('aria-checked'),'true');
    assert.equal(await page.locator('#synthInputSection').getAttribute('data-input-mode'),'keyboard');
    check('all thirty original static sounds are saved without paging or truncation');
    const thirty=await importVgm('self-authored-thirty-sounds.vgm',makePagedInstrumentVgm(),30);
    assert.equal(thirty.length,30);assert(thirty.every(value=>value.startsWith('/presets/self-authored-thirty-sounds/')));
    assert.equal(await page.evaluate(()=>window.audit.contexts.length),0);
    assert.equal(await page.locator('#keyboard .key').count(), 36);
    await page.click('#startAudio');
    for (let attempt = 0; !initialWasmSeen && attempt < 100; attempt++) await page.waitForTimeout(25);
    assert(initialWasmSeen,'initial WASM request reached the delay gate');
    check('initialization adopts source and Master edits / released startup key stays silent');
    await page.keyboard.down('a'); await page.keyboard.up('a');
    await choose('#source','wave'); await setMaster(0);
    assert.equal(await page.locator('#masterVolumeValue').textContent(),'0%');
    releaseInitialWasm();
    await page.waitForFunction(() => document.querySelector('#audioStatus').textContent.startsWith('Audio ready'));
    let state = await waitState(value => value.preset.source === 'wave' && value.preset.pulse.duty === .25);
    assert.equal(state.capacity,1); assert.equal(state.voices.length,0);
    assert.equal(await page.evaluate(() => window.audit.outgoing.filter(message => message.method === 'noteOn').length),0);
    await page.keyboard.down('a'); await waitState(value => value.voices.length === 1); await silent();
    await setMaster(.7); await sound(); await page.keyboard.up('a'); await waitState(value => value.voices.length === 0);
    await menuClick('#resetPreset'); await waitState(value => value.preset.source === 'pulse' && value.capacity === 2);
    assert.equal(await page.evaluate(() => window.audit.contexts.length),1);
    assert.equal(await page.evaluate(() => window.audit.analysers.length),1, 'one final destination branch; monitor is passive');

    check('Keyboard tremolo beside Fret and String / repeating the held channel');
    assert.equal(await page.locator('.fretboard-summary #tremoloMode [aria-checked=true]').getAttribute('data-choice-value'),'normal');
    assert(await page.isDisabled('#tremoloInterval'));
    assert(await page.isDisabled('#tremoloOffInterval'));
    assert.equal(await page.locator('#tremoloOffInterval').getAttribute('aria-valuenow'),'10');
    for(const mode of ['on','on-off']){
      await choose('#tremoloMode',mode);
      await page.keyboard.down('a');
      const held=(await waitState(value=>value.voices.length===1)).voices[0];
      await page.waitForFunction(id=>window.audit.outgoing.filter(m=>m.method==='keyboardGate'&&m.args[0]===id).length>=2,held.id);
      const gates=await page.evaluate(id=>window.audit.outgoing.filter(m=>m.method==='keyboardGate'&&m.args[0]===id).map(m=>m.args[1]),held.id);
      assert.deepEqual(gates.slice(0,2),[mode==='on',true]);
      await number('#tremoloInterval',126);
      assert.equal(await page.isDisabled('#tremoloOffInterval'),mode==='on');
      if(mode==='on-off')await number('#tremoloOffInterval',0);
      await choose('#tremoloMode',mode);
      await page.keyboard.down('s'); await waitState(value=>value.voices.length===2);
      await page.keyboard.up('s'); await number('#tremoloInterval',125);
      assert.deepEqual((await inspect()).voices,[held]);
      await page.keyboard.up('a');await waitState(value=>value.voices.length===0);
    }
    await choose('#tremoloMode','normal');

    check('Octave affects subsequent keys and retains the original held note');
    await page.keyboard.down('a');
    const beforeOctave=(await waitState(value=>value.voices.length===1)).voices[0];
    await page.click('#octaveUp');
    assert.deepEqual((await inspect()).voices,[beforeOctave]);
    await page.keyboard.up('a'); await waitState(value=>value.voices.length===0);
    await page.keyboard.down('a'); await waitState(value=>value.voices[0]?.midi===beforeOctave.midi+12);
    await page.keyboard.up('a'); await page.click('#octaveDown');

    check('two Pulse owners / oldest stealing / late key release');
    await page.keyboard.down('a'); state = await waitState(value => value.voices.length === 1);
    const first = state.voices[0]; await sound();
    await page.keyboard.down('s'); state = await waitState(value => value.voices.length === 2);
    const second = state.voices.find(voice => voice.id !== first.id);
    assert.notEqual(first.channel, second.channel);
    const pulseLevel = await page.evaluate(() => window.audit.sample()); assert(pulseLevel.finite);
    await page.keyboard.down('d'); state = await waitState(value => value.voices.length === 2 && !value.voices.some(voice => voice.id === first.id));
    const replacement = state.voices.find(voice => voice.id !== second.id);
    assert.equal(replacement.channel, first.channel);
    await page.keyboard.up('a'); state = await inspect(); assert(state.voices.some(voice => voice.id === replacement.id));
    assert.equal(await page.locator('#keyboard .key[aria-pressed=true]').count(),2);

    check('Duty buttons preserve held Pulse owners / subsequent letter keys play immediately');
    const ownersBeforeDuty=state.voices.map(voice=>voice.id);
    const attacksBeforeDuty=await page.evaluate(()=>window.audit.outgoing.filter(message=>message.method==='noteOn').length);
    await choose('#pulseDuty',.125);
    state=await waitState(value=>value.preset.pulse.duty===.125);
    assert.deepEqual(state.voices.map(voice=>voice.id),ownersBeforeDuty);
    assert.equal(state.registers[1]&0xc0,0);assert.equal(state.registers[6]&0xc0,0);
    assert.equal(await page.evaluate(()=>window.audit.outgoing.filter(message=>message.method==='noteOn').length),attacksBeforeDuty);
    await sound();
    await page.keyboard.up('s');await page.keyboard.up('d');await waitState(value=>value.voices.length===0);
    await page.keyboard.down('a');await waitState(value=>value.voices.length===1);await sound();
    await page.keyboard.up('a');await waitState(value=>value.voices.length===0);
    await page.keyboard.down('s');await page.keyboard.down('d');state=await waitState(value=>value.voices.length===2);

    check('paired live Pitch wheels / bidirectional synchronization / spring reset');
    const ownersBeforePitch = state.voices.map(voice => voice.id), registersBeforePitch = [...state.registers];
    const attacksBeforePitch = await page.evaluate(() => window.audit.outgoing.filter(message => message.method === 'noteOn').length);
    await page.locator('#pitchBend').evaluate(input => {input.value = '1';input.dispatchEvent(new Event('input', {bubbles:true}));});
    state = await waitState(value => value.pitch === 1);
    await assertPitchUi(1);
    assert.deepEqual(state.voices.map(voice => voice.id), ownersBeforePitch);
    assert.notDeepEqual(state.registers.slice(3,5), registersBeforePitch.slice(3,5));
    assert.equal(await page.evaluate(() => window.audit.outgoing.filter(message => message.method === 'noteOn').length), attacksBeforePitch);
    await page.locator('#keyboardPitchBend').evaluate(input=>{input.value='-1';input.dispatchEvent(new Event('input',{bubbles:true}));});
    state=await waitState(value=>value.pitch===-1);await assertPitchUi(-1);
    assert.deepEqual(state.voices.map(voice=>voice.id),ownersBeforePitch);
    assert.equal(await page.evaluate(()=>window.audit.outgoing.filter(message=>message.method==='noteOn').length),attacksBeforePitch);
    await page.dispatchEvent('#keyboardPitchBend','pointerup');await waitState(value=>value.pitch===0);await assertPitchUi(0);
    await page.locator('#pitchBend').evaluate(input=>{input.value='.5';input.dispatchEvent(new Event('input',{bubbles:true}));});
    await waitState(value=>value.pitch===.5);await assertPitchUi(.5);
    await page.dispatchEvent('#pitchBend','pointercancel');await waitState(value=>value.pitch===0);await assertPitchUi(0);
    check('final Master mute and restore / 380% boost');
    await setMaster(0); await silent(); assert.equal((await inspect()).voices.length,2);
    await setMaster(.7); await sound();
    const normalColor = await page.locator('#masterVolume').evaluate(input => getComputedStyle(input).accentColor);
    await setMaster(3.8);
    assert.equal(await page.locator('#masterVolumeValue').textContent(),'380%');
    assert.equal(await page.locator('#masterVolume').getAttribute('data-boosted'),'true');
    assert.notEqual(await page.locator('#masterVolume').evaluate(input => getComputedStyle(input).accentColor), normalColor);
    await setMaster(.7); await page.keyboard.up('s'); await page.keyboard.up('d'); await waitState(value => value.voices.length === 0);
    for(const selector of pitchWheels) {
      await page.locator(selector).focus();
      await page.keyboard.down('a');await waitState(value=>value.voices.length===1);await sound();
      await page.keyboard.up('a');await waitState(value=>value.voices.length===0);
    }

    check('CH1 Sweep selects one hardware Pulse voice');
    for (const selector of ['#sweepPeriod','#sweepShift']) for (const delta of [-1,1]) assert.equal(await stepButton(selector,delta).isDisabled(),true);
    for (const value of ['up','down']) assert.equal(await choiceButton('#sweepDirection',value).isDisabled(),true);
    await page.locator('label[for=sweepEnabled] span').click();
    await waitState(value => value.capacity === 1);
    assert.equal(await page.locator('#sweepEnabled').evaluate(el=>document.activeElement===el),false);
    await page.keyboard.down('a'); await waitState(value=>value.voices.length===1);
    await page.keyboard.up('a'); await waitState(value=>value.voices.length===0);
    for (const selector of ['#sweepPeriod','#sweepShift']) for (const delta of [-1,1]) assert.equal(await stepButton(selector,delta).isDisabled(),false);
    for (const value of ['up','down']) assert.equal(await choiceButton('#sweepDirection',value).isDisabled(),false);
    await choose('#sweepDirection','up');await waitState(value=>value.preset.pulse.sweep.direction==='up');
    await choose('#sweepDirection','down');await waitState(value=>value.preset.pulse.sweep.direction==='down');
    await number('#sweepPeriod',4); await waitState(value => value.preset.pulse.sweep.period === 4);
    await number('#sweepPeriod',3); await waitState(value => value.preset.pulse.sweep.period === 3);
    if (config.screenshots) await page.screenshot({path:path.join(config.screenshots,`dmg-${name}-steppers-desktop.png`),fullPage:true});
    await page.keyboard.down('a'); state = await waitState(value => value.voices.length === 1); const sweepFirst = state.voices[0].id;
    await number('#sweepPeriod', 4);
    await waitState(value => ((value.registers[0] >> 4) & 7) === 4 && value.voices[0]?.id === sweepFirst);
    await page.keyboard.down('s'); state = await waitState(value => value.voices.length === 1 && value.voices[0].id !== sweepFirst);
    assert.equal(state.voices[0].channel,0);
    await page.keyboard.up('a'); assert.equal((await inspect()).voices[0].id,state.voices[0].id);
    await page.uncheck('#sweepEnabled');
    await waitState(value => value.capacity === 2 && value.voices[0]?.id === state.voices[0].id);
    await sound(); await page.keyboard.up('s'); await waitState(value => value.voices.length === 0);

    check('Wave source choice leaves immediate keyboard performance / auto-applied drawing');
    await choose('#source','wave'); state = await waitState(value => value.preset.source === 'wave');
    assert.equal(state.capacity,1); assert.equal(state.voices.length,0);
    for(const selector of pitchWheels) assert.equal(await page.isDisabled(selector),false);
    await page.keyboard.down('a'); state = await waitState(value => value.voices.length === 1); await sound();
    assert.equal(state.voices[0].channel,2);
    const waveBefore = [...state.preset.wave.samples], waveOwner = state.voices[0].id;
    const waveUpdates = () => page.evaluate(() => window.audit.outgoing.filter(message => message.method === 'setPreset').length);
    const releaseCount = await waveUpdates();
    const wave = page.locator('#waveCanvas'); await wave.scrollIntoViewIfNeeded(); const rect = await wave.boundingBox(); assert(rect);
    await page.mouse.move(rect.x + rect.width * .15, rect.y + rect.height * .2); await page.mouse.down();
    await page.mouse.move(rect.x + rect.width * .8, rect.y + rect.height * .75, {steps:12});
    state = await inspect(); assert.deepEqual(state.preset.wave.samples,waveBefore); assert.equal(state.voices[0].id,waveOwner);
    assert.equal(await waveUpdates(),releaseCount);
    await page.mouse.up(); state = await waitState(value => JSON.stringify(value.preset.wave.samples) !== JSON.stringify(waveBefore));
    assert.equal(await waveUpdates(),releaseCount+1);
    assert.equal(state.voices[0].id,waveOwner); assert.equal(state.preset.wave.samples.length,32); await sound();
    assert(state.preset.wave.samples.every(value => Number.isInteger(value) && value >= 0 && value <= 15));
    await page.keyboard.up('a'); await page.keyboard.down('a'); await waitState(value => value.voices.length === 1); await sound(); await page.keyboard.up('a');
    await page.click('[data-wave-shape="saw"]'); state = await waitState(value => value.preset.wave.samples[0] === 0 && value.preset.wave.samples.at(-1) === 15);

    assert.equal(await page.locator('#waveApplyTiming [aria-checked=true]').getAttribute('data-choice-value'),'release');
    await choose('#waveApplyTiming','manual');
    const savedWave = state.preset.wave.samples;
    await page.keyboard.down('a'); await waitState(value => value.voices.length === 1);
    const manualCount = await waveUpdates();
    await page.click('[data-wave-shape="square"]');
    assert.deepEqual((await inspect()).preset.wave.samples,savedWave);
    assert(await page.locator('#applyWave').isEnabled());
    assert.equal(await waveUpdates(),manualCount);
    await page.click('#applyWave');
    state = await waitState(value => JSON.stringify(value.preset.wave.samples)!==JSON.stringify(savedWave));
    assert.equal(state.voices.length,1); assert.equal(await waveUpdates(),manualCount+1); await sound();
    await choose('#waveApplyTiming','live');
    await wave.scrollIntoViewIfNeeded();
    const liveRect = await wave.boundingBox(), startWave = state.preset.wave.samples;
    await page.mouse.move(liveRect.x+liveRect.width*.3, liveRect.y+liveRect.height*.5);
    await page.mouse.down();
    await waitState(value => JSON.stringify(value.preset.wave.samples)!==JSON.stringify(startWave));
    await page.mouse.move(liveRect.x+liveRect.width*.6,liveRect.y+liveRect.height*.2,{steps:12});
    await sound();
    await page.keyboard.up('a'); await waitState(value => value.voices.length === 0);
    await page.mouse.move(liveRect.x+liveRect.width*.8,liveRect.y+liveRect.height*.75);
    await page.mouse.up(); await silent(); assert.equal((await inspect()).voices.length,0);
    await choose('#waveApplyTiming','release');

    check('Noise source / monophonic ownership / live clock without note pitch');
    await choose('#source','noise'); state = await waitState(value => value.preset.source === 'noise');
    assert.equal(state.capacity,1);
    for(const selector of pitchWheels) await page.waitForFunction(s=>document.querySelector(s).disabled,selector);
    await assertPitchUi(0);
    await page.keyboard.down('a'); state = await waitState(value => value.voices.length === 1); await sound();
    const noiseOwner = state.voices[0].id, oldClock = state.registers[18]; assert.equal(state.voices[0].channel,3);
    const noiseAttacks = await page.evaluate(() => window.audit.outgoing.filter(message => message.method === 'noteOn').length);
    await number('#noiseShift',6); state = await waitState(value => value.preset.noise.shift === 6);
    assert.equal(state.voices[0].id,noiseOwner); assert.notEqual(state.registers[18],oldClock);
    assert.equal(await page.evaluate(() => Boolean(document.activeElement?.matches('input,select,textarea'))),false, 'pointer steppers leave performance keys available');
    await number('#noiseDivisor',4); state = await waitState(value => value.preset.noise.divisor === 4);
    assert.equal(state.voices[0].id,noiseOwner); await sound();
    await number('#noiseDivisor',3); state = await waitState(value => value.preset.noise.divisor === 3);
    assert.equal(state.voices[0].id,noiseOwner);
    assert.equal(await page.evaluate(() => window.audit.outgoing.filter(message => message.method === 'noteOn').length),noiseAttacks, 'live steppers do not retrigger held notes');
    await page.keyboard.up('a'); await waitState(value => value.voices.length === 0);
    await page.keyboard.down('a'); state = await waitState(value => value.voices.length === 1); await sound();
    const steppedNoiseOwner=state.voices[0].id;
    assert.notEqual(steppedNoiseOwner,noiseOwner, 'a subsequent performance key still triggers after stepping');
    await choose('#noiseWidth',7); state = await waitState(value => value.preset.noise.width === 7); assert.equal(state.voices[0].id,steppedNoiseOwner);
    const noiseClock = state.registers[18];
    await page.keyboard.down('s'); state = await waitState(value => value.voices.length === 1 && value.voices[0].id !== steppedNoiseOwner);
    assert.equal(state.registers[18],noiseClock);
    await page.keyboard.up('a'); assert.equal((await inspect()).voices[0].id,state.voices[0].id);
    await page.keyboard.up('s'); await stop();

    check('steppers clamp to hardware bounds / keyboard arrows keep performance access');
    await stepButton('#noiseShift',-1).focus();
    await page.keyboard.press('ArrowRight'); await waitState(value => value.preset.noise.shift === 7);
    assert.equal(await stepButton('#noiseShift',-1).evaluate(button=>document.activeElement===button),true);
    await page.keyboard.down('a'); await waitState(value=>value.voices.length===1); await sound();
    await page.keyboard.up('a'); await waitState(value=>value.voices.length===0);
    await page.keyboard.press('ArrowLeft'); await waitState(value=>value.preset.noise.shift===6);
    await page.keyboard.press('Home'); await waitState(value=>value.preset.noise.shift===0);
    assert.equal(await stepButton('#noiseShift',-1).isDisabled(),true);
    assert.equal(await stepButton('#noiseShift',1).isDisabled(),false);
    await stepButton('#noiseShift',1).focus();
    await page.keyboard.press('End'); await waitState(value=>value.preset.noise.shift===15);
    assert.equal(await stepButton('#noiseShift',1).isDisabled(),true);
    assert.equal(await stepButton('#noiseShift',-1).isDisabled(),false);
    await number('#noiseShift',6); await waitState(value=>value.preset.noise.shift===6);
    assert.equal(await page.locator('#noiseShift').evaluate(output=>output.tagName),'OUTPUT');
    // The center value is also a pointer control; dragging cannot steal a
    // held keyboard owner or send another trigger into the real APU.
    await page.keyboard.down('a'); state=await waitState(value=>value.voices.length===1);
    const dragOwner=state.voices[0].id;
    const dragAttacks=await page.evaluate(()=>window.audit.outgoing.filter(message=>message.method==='noteOn').length);
    await page.locator('#noiseShift').scrollIntoViewIfNeeded();
    const valueRect=await page.locator('#noiseShift').boundingBox();assert(valueRect);
    await page.mouse.move(valueRect.x+valueRect.width/2,valueRect.y+valueRect.height/2);await page.mouse.down();
    await page.mouse.move(valueRect.x+valueRect.width/2+16,valueRect.y+valueRect.height/2,{steps:4});
    state=await waitState(value=>value.preset.noise.shift===8);assert.equal(state.voices[0].id,dragOwner);
    await page.mouse.up();
    assert.equal(await page.evaluate(()=>window.audit.outgoing.filter(message=>message.method==='noteOn').length),dragAttacks);
    await page.keyboard.up('a');await waitState(value=>value.voices.length===0);
    await number('#noiseShift',6);
    if(config.screenshots){
      await page.setViewportSize({width:390,height:844});
      await page.waitForFunction(()=>{
        const canvas=document.querySelector('#outputCanvas');
        return canvas.width===Math.max(240,Math.round(canvas.clientWidth));
      });
      assert(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1);
      await page.screenshot({path:path.join(config.screenshots,`dmg-${name}-steppers-mobile.png`),fullPage:true});
      await page.setViewportSize({width:1180,height:940});
    }

    check('portable preset download / passive JSON import / explicit Files apply / invalid preset preserves held sound');
    const downloadEvent = page.waitForEvent('download'); await menuClick('#savePreset');
    const download = await downloadEvent, saved = JSON.parse(await fs.readFile(await download.path(),'utf8'));
    assert.equal(saved.format,'tetorica-gameboy-voice'); assert.equal(saved.version,1); assert.equal(saved.source,'noise');
    await choose('#source','pulse'); await waitState(value => value.preset.source === 'pulse');
    await page.setInputFiles('#presetFileInput',{name:'gameboy-roundtrip.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(saved))});
    await page.waitForFunction(()=>document.querySelector('#dmgFilesStatus').textContent.startsWith('Added'));
    assert.equal((await inspect()).preset.source,'pulse','JSON import only saves the file');
    await selectFile('/gameboy-roundtrip.json');
    state = await waitState(value => value.preset.source === 'noise'); assert.deepEqual(state.preset,saved); assert.equal(state.voices.length,0);
    await page.keyboard.down('a'); state = await waitState(value => value.voices.length === 1); await sound();
    const intact = structuredClone(state), invalid = structuredClone(saved); invalid.wave.samples[0] = 16;
    await page.setInputFiles('#presetFileInput',{name:'invalid-gameboy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(invalid))});
    await page.waitForFunction(()=>document.querySelector('#audioStatus').dataset.error==='true');
    assert.equal(await page.locator('#dmgFilesTree button[data-file-path="/invalid-gameboy.json"]').count(),0,'invalid instrument import is rejected before storage');
    state = await inspect(); assert.deepEqual(state.preset,intact.preset); assert.deepEqual(state.voices,intact.voices); await sound();
    await page.keyboard.up('a'); await stop();
    await menuClick('#copyCode'); await page.waitForFunction(() => !document.querySelector('#codeOutput').hidden && document.querySelector('#codeOutput').value.includes('gameboy.noise.setVoice'));
    assert.match(await page.inputValue('#codeOutput'),/gameboy\.noise\.keyOn\(\)/);

    check('VGM/VGZ saved preset selection / all four physical channels / keyboard audition');
    await page.keyboard.down('a');state=await waitState(value=>value.voices.length===1);await sound();
    const beforeVgm=structuredClone(state),imported=await importVgm('self-authored-gameboy.vgm',makeInstrumentVgm(),4);
    state=await inspect();assert.deepEqual(state.preset,beforeVgm.preset);assert.deepEqual(state.voices,beforeVgm.voices);
    const importVoice=async(label,predicate)=>{
      const filename=imported.find(value=>value.slice(value.lastIndexOf('/')+1).startsWith(label));assert(filename,'saved '+label);
      await selectFile(filename);const current=await waitState(value=>predicate(value.preset));
      assert.equal(current.voices.length,0,'choosing a saved instrument releases held voices');
      assert.equal(await page.locator('#synthInputSection').getAttribute('data-input-mode'),'keyboard');
      assert.equal(await page.evaluate(()=>Boolean(document.activeElement?.matches('input:not([type=range]),select,textarea'))),false);
      await page.keyboard.up('a');await page.keyboard.down('a');await waitState(value=>value.voices.length===1);await sound();
      await page.keyboard.up('a');await waitState(value=>value.voices.length===0);return current;
    };
    state=await importVoice('Pulse CH1',preset=>preset.source==='pulse'&&preset.pulse.volume===10&&preset.pulse.sweep.enabled);
    assert.deepEqual(state.preset.pulse,{duty:.5,volume:10,envelope:{direction:'down',period:0},sweep:{enabled:true,direction:'down',period:2,shift:1}});
    assert.deepEqual(state.preset.pan,{left:true,right:true});assert.equal(state.capacity,1);
    state=await importVoice('Pulse CH2',preset=>preset.source==='pulse'&&preset.pulse.volume===9&&!preset.pulse.sweep.enabled);
    assert.equal(state.preset.pulse.duty,.25);assert.equal(state.capacity,2);
    state=await importVoice('Wave CH3',preset=>preset.source==='wave'&&preset.wave.level===.5);assert.deepEqual(state.preset.wave.samples,vgmWave);
    state=await importVoice('Noise CH4',preset=>preset.source==='noise'&&preset.noise.volume===11);
    assert.deepEqual(state.preset.noise,{volume:11,envelope:{direction:'down',period:0},divisor:3,shift:4,width:7});
    await page.keyboard.down('a');state=await waitState(value=>value.voices.length===1);await sound();
    const beforeBadVgm=structuredClone(state),presetsBeforeError=(await presetPaths()).sort();
    for(const [name,buffer] of [['broken.vgm',Buffer.from('not a VGM')],['no-gameboy.vgm',makeInstrumentVgm({gameboy:false})]]) {
      await page.setInputFiles('#vgmFileInput',{name,mimeType:'application/octet-stream',buffer});
      await page.waitForFunction(()=>document.querySelector('#vgmImport').dataset.loading==='false'&&document.querySelector('#vgmStatus').dataset.error==='true');
      state=await inspect();assert.deepEqual(state.preset,beforeBadVgm.preset);assert.deepEqual(state.voices,beforeBadVgm.voices);
      assert.deepEqual((await presetPaths()).sort(),presetsBeforeError);await sound();
    }
    check('cancelled asynchronous VGM read cannot save late presets or replace a held sound');
    await page.evaluate(()=>{
      const original=File.prototype.arrayBuffer;window.audit.restoreFileRead=()=>{File.prototype.arrayBuffer=original;};
      File.prototype.arrayBuffer=function(...args){
        const bytes=original.apply(this,args);if(this.name!=='slowfixture.vgm') return bytes;
        return bytes.then(value=>new Promise(resolve=>{window.audit.releaseSlowVgm=()=>resolve(value);})).finally(()=>{window.audit.slowVgmCompleted=true;});
      };
    });
    await page.setInputFiles('#vgmFileInput',{name:'slowfixture.vgm',mimeType:'application/octet-stream',buffer:makePagedInstrumentVgm()});
    await page.waitForFunction(()=>typeof window.audit.releaseSlowVgm==='function');
    assert.equal(await page.locator('#vgmImport').getAttribute('data-loading'),'true');await menuClick('#cancelVgm');
    await page.evaluate(()=>{window.audit.releaseSlowVgm();window.audit.restoreFileRead();});await page.waitForFunction(()=>window.audit.slowVgmCompleted===true);
    assert.equal(await page.locator('#vgmImport').getAttribute('data-loading'),'false');assert.match(await page.locator('#vgmStatus').textContent(),/cancelled.*Current instrument kept/);
    assert.deepEqual((await presetPaths()).sort(),presetsBeforeError);
    state=await inspect();assert.deepEqual(state.preset,beforeBadVgm.preset);assert.deepEqual(state.voices,beforeBadVgm.voices);await sound();
    await importVgm('self-authored-gameboy.vgz',gzipSync(makeInstrumentVgm()),4);
    state=await inspect();assert.deepEqual(state.preset,beforeBadVgm.preset);assert.deepEqual(state.voices,beforeBadVgm.voices);
    await page.keyboard.up('a');await waitState(value=>value.voices.length===0);
    if(config.screenshots) {
      await page.setViewportSize({width:390,height:844});
      await page.waitForFunction(()=>{const canvas=document.querySelector('#outputCanvas');return canvas.width===Math.max(240,Math.round(canvas.clientWidth));});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)<=1,'saved VGM presets fit a narrow screen');
      await page.screenshot({path:path.join(config.screenshots,`dmg-${name}-vgm-mobile.png`),fullPage:true});await page.setViewportSize({width:1180,height:940});
    }

    check('choice-button keyboard navigation / letters remain playable / blur releases');
    await menuClick('#resetPreset'); await waitState(value => value.preset.source === 'pulse');
    assert.equal(await page.locator('#source [role=radio][tabindex="0"]').count(),1);
    await choiceButton('#source','pulse').focus();await page.keyboard.press('ArrowRight');
    await waitState(value => value.preset.source === 'wave');
    assert.equal(await choiceButton('#source','wave').evaluate(button=>document.activeElement===button),true);
    assert.equal(await choiceButton('#source','wave').getAttribute('aria-checked'),'true');
    await page.keyboard.down('a');await waitState(value=>value.voices.length===1);await sound();
    await page.keyboard.up('a');await waitState(value=>value.voices.length===0);
    await page.keyboard.press('Home');await waitState(value=>value.preset.source==='pulse');
    await page.keyboard.press('End');await waitState(value=>value.preset.source==='noise');
    await page.keyboard.press('ArrowRight');await waitState(value=>value.preset.source==='pulse');
    await page.keyboard.press('ArrowDown');await waitState(value=>value.preset.source==='wave');
    await page.keyboard.down('a'); await waitState(value => value.voices.length === 1); await sound();
    await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await page.keyboard.up('a'); await waitState(value => value.voices.length === 0);
    await page.waitForFunction(() => document.querySelectorAll('#keyboard .key[aria-pressed=true]').length === 0);

    check('desktop/mobile layout / explicit audio-context recovery');
    if (config.screenshots) await page.screenshot({path:path.join(config.screenshots,`dmg-${name}-desktop.png`),fullPage:true});
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(()=>{
      const canvas=document.querySelector('#outputCanvas');
      return canvas.width===Math.max(240,Math.round(canvas.clientWidth));
    });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(overflow <= 1, `${name} mobile overflow: ${overflow}`);
    await assertPitchPositions();
    if (config.screenshots) await page.screenshot({path:path.join(config.screenshots,`dmg-${name}-mobile.png`),fullPage:true});
    await page.setViewportSize({width:1180,height:940});
    await page.evaluate(() => window.audit.contexts.at(-1).close());
    await page.waitForFunction(() => document.querySelector('#audioStatus').textContent.includes('AudioContext was closed') && !document.querySelector('#startAudio').disabled);
    await page.click('#startAudio'); await page.waitForFunction(() => document.querySelector('#audioStatus').textContent.startsWith('Audio ready'));
    assert.equal(await page.evaluate(() => window.audit.contexts.length),2);
    await page.keyboard.down('a'); await waitState(value => value.voices.length === 1); await sound(); await page.keyboard.up('a'); await stop();
    assert.deepEqual(errors,[]); assert.deepEqual(missing,[]); assert.deepEqual(external,[]);
    console.log(`PASS ${name}: standalone DMG Synth`);
    return {engine:name, sampleRate:await page.evaluate(() => window.audit.contexts.at(-1).sampleRate), pulseLevel,
      productName:'Tetorica DMG Synth',productIcon:true,localFavicons:true,legacyRedirect,
      lazyStartup:true, editingSilent:true, startupLatestSource:true, startupLatestMaster:true, startupKeyRelease:true,
      physicalPulseRoundRobin:true, lateReleaseSafe:true, sweepCapacity:true,
      livePitch:true, pairedPitchWheels:true, pitchPositions:true, pitchUiSync:true, pitchSpringReset:true,
      focusedPitchKeyboardPerformance:true, noiseDisablesBothPitchWheels:true,
      masterMuteRestore:true, master380:true, waveDrawingAutoApply:true, noiseClockLive:true,
      buttonSteppers:true, heldNoteStepperEdits:true, stepperDrag:true, stepperBounds:true, stepperKeyboardAccess:true,
      noiseIgnoresNotePitch:true, presetRoundTrip:true, invalidPresetAtomic:true, copyJavaScript:true,
      vgmImportSilent:true, vgmFourChannelVoices:true, vgmSelectionKeyboard:true, vgmFailuresKeepSound:true,
      vgzImport:true, vgmSavedPresets:true, vgmBulkPresets:true, vgmCancelledReadSafe:true,
      buttonChoices:true, heldDutyChoiceEdit:true, choiceKeyboardPerformance:true, choiceKeyboardNavigation:true,
      sweepChoiceDisabled:true, blurRelease:true, contextRecovery:true,
      finalDestinationMeasurement:true, physicalOutput:'muted', mobileOverflow:overflow, pageErrors:errors, missingAssets:missing, externalRequests:external};
  } catch (error) {
    if (page && config.screenshots) await page.screenshot({path:path.join(config.screenshots,`dmg-${name}-failure.png`),fullPage:true}).catch(() => {});
    error.message = `${name}, ${stage}: ${error.message}; pageErrors=${JSON.stringify(errors)}; missing=${JSON.stringify(missing)}`;
    throw error;
  } finally {releaseInitialWasm(); await browser.close();}
}

(async () => {
  await fs.mkdir(path.dirname(config.out),{recursive:true});
  if (config.screenshots) await fs.mkdir(config.screenshots,{recursive:true});
  const server = http.createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url,'http://localhost').pathname);
      const filename = path.resolve(config.root, `.${pathname}`);
      if (!filename.startsWith(config.root + path.sep)) throw new Error('Outside server root');
      const bytes = await fs.readFile(filename);
      response.writeHead(200, {'Content-Type':mime[path.extname(filename)] ?? 'application/octet-stream'}); response.end(bytes);
    } catch {response.writeHead(404); response.end();}
  });
  const rows = [];
  try {
    await new Promise((resolve,reject) => {server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    const origin = `http://127.0.0.1:${server.address().port}`;
    for (const [name,engine] of [['chromium',chromium],['webkit',webkit]]) rows.push(await runEngine(name,engine,origin));
    await fs.writeFile(config.out,JSON.stringify({passed:true,entry:config.entry,rows},null,2)+'\n');
    console.log(`DMG Synth browser check passed: ${rows.length} browsers; ${config.out}`);
  } catch (error) {
    await fs.writeFile(config.out,JSON.stringify({passed:false,entry:config.entry,error:error.message,rows},null,2)+'\n');
    throw error;
  } finally {if (server.listening) await new Promise(resolve => server.close(resolve));}
})().catch(error => {console.error(error);process.exitCode = 1;});
