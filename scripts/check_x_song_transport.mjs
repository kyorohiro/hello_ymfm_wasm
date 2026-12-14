// SPDX-License-Identifier: BSD-3-Clause
// Supply a song longer than 18 seconds, followed by its PDX if required.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, webkit} from 'playwright';
import {mdxBankName} from '../docs/synth-x-fm2151/mdx.js';
import {createStoredZipBytes} from '../docs/vgm_analyzer/stored_zip.js';

import {x1PsgSong} from '../test/support/x1-psg-song.mjs';

const files = process.argv.slice(2);
assert.ok(files.length, 'Expected a song path');
async function checkBankSelection(page, scorePath, bankPath) {
  const score = await readFile(scorePath);
  const name = mdxBankName(score);
  if (!name) return;
  const bank = await readFile(bankPath);
  const archive = createStoredZipBytes([
    {name:'first/song.mdx', data:score},
    {name:'second/song.mdx', data:score},
    {name:'other/song.mdx', data:score},
    {name:'second/' + name, data:bank},
    {name:'other/' + name, data:new Uint8Array(1)},
  ]);
  const input = page.locator('#songFile');
  const play = page.locator('#playSong');
  const choice = page.locator('#songBankChoice');
  await input.setInputFiles({name:'banks.zip', mimeType:'application/zip', buffer:Buffer.from(archive)});
  // The page already contains the original song, followed by the three ZIP songs.
  await play.click();
  await choice.waitFor();
  assert.equal(await choice.locator('option').count(), 3);
  await page.locator('#songs').selectOption({label:'banks.zip/second/song.mdx'});
  assert.ok(await choice.isHidden());
  await play.click();
  await page.waitForFunction(() => !pauseSong.disabled);
  await page.locator('#songs').selectOption({label:'banks.zip/first/song.mdx'});
  await play.click();
  await choice.waitFor();
  const label = await choice.locator('option').allTextContents();
  await choice.selectOption({label:label.find(path => path.endsWith('/other/' + name))});
  await choice.waitFor();
  await page.waitForFunction(() => !playSong.disabled && document.querySelector('#status').textContent.includes('PDX'));
  await choice.selectOption({label:label.find(path => path.endsWith('/second/' + name))});
  await page.waitForFunction(() => !pauseSong.disabled);
  await page.locator('#stopSong').click();
  await play.click();
  await page.waitForFunction(() => !pauseSong.disabled);
  assert.ok(await choice.isHidden());
  await page.locator('#songs').selectOption({label:'banks.zip/other/song.mdx'});
  await play.click();
  await choice.waitFor();
  assert.ok((await page.locator('#status').textContent()).includes('Incomplete PDX'));
  await choice.selectOption({label:label.find(path => path.endsWith('/second/' + name))});
  await page.waitForFunction(() => !pauseSong.disabled);
  await input.setInputFiles(scorePath);
  await play.click();
  await page.locator('#attachBank').waitFor();
  assert.ok(await choice.isHidden());
  const external = page.locator('#songBankFile');
  await external.setInputFiles({name:'wrong.pdx', mimeType:'application/octet-stream', buffer:bank});
  await page.waitForFunction(() => !attachBank.hidden && document.querySelector('#status').textContent.startsWith('Select '));
  await external.setInputFiles({name, mimeType:'application/octet-stream', buffer:Buffer.alloc(1)});
  await page.waitForFunction(() => !attachBank.hidden && !playSong.disabled && document.querySelector('#status').textContent.includes('Incomplete PDX'));
  await external.setInputFiles(bankPath);
  await page.waitForFunction(() => !pauseSong.disabled);
  const companion = entries => ({
    name:'companion.zip', mimeType:'application/zip', buffer:Buffer.from(createStoredZipBytes(entries)),
  });
  for (const picker of [input, external]) {
    await input.setInputFiles(scorePath);
    await play.click();
    await page.locator('#attachBank').waitFor();
    const song = await page.locator('#songs').inputValue();
    await picker.setInputFiles(companion([
      {name:'old/' + name, data:new Uint8Array(1)}, {name:'new/' + name, data:bank},
    ]));
    await choice.waitFor();
    assert.equal(await choice.locator('option').count(), 3);
    await page.locator('#songs').selectOption('0');
    assert.ok(await choice.isHidden());
    await page.locator('#songs').selectOption(song);
    await play.click();
    await choice.waitFor();
    const labels = await choice.locator('option').allTextContents();
    await choice.selectOption({label:labels.find(path => path.endsWith('/new/' + name))});
    await page.waitForFunction(() => !pauseSong.disabled);
  }
  await input.setInputFiles(scorePath);
  await play.click();
  await page.locator('#attachBank').waitFor();
  await external.setInputFiles(companion([{name:'single/' + name, data:bank}]));
  await page.waitForFunction(() => !pauseSong.disabled);

  await input.setInputFiles(scorePath);
  await play.click();
  await page.locator('#attachBank').waitFor();
  // Hold just this ZIP read until another song has been selected.
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      if (this.name === 'companion.zip') {
        File.prototype.arrayBuffer = read;
        await new Promise(resolve => { window.finishBankRead = resolve; });
      }
      return read.call(this);
    };
  });
  await external.setInputFiles(companion([{name, data:bank}]));
  await page.waitForFunction(() => typeof window.finishBankRead === 'function');
  await page.locator('#songs').selectOption('0');
  await page.evaluate(() => window.finishBankRead());
  await page.waitForFunction(() => !songBankFile.disabled);
  assert.equal(await page.locator('#songs').inputValue(), '0');
  assert.ok(await play.isEnabled());
  assert.ok(await page.locator('#stopSong').isDisabled());

  // Two songs in one ZIP share the later bank import. Another ZIP selected
  // in the very same dialog is independent, even for identical bank names.
  const songZip = (filename, paths) => ({
    name:filename, mimeType:'application/zip',
    buffer:Buffer.from(createStoredZipBytes(paths.map(path => ({name:path, data:score})))),
  });
  await input.setInputFiles([songZip('album.zip', ['one.mdx', 'two.mdx']), songZip('other.zip', ['three.mdx'])]);
  const songs = page.locator('#songs');
  const selectTitle = async title => songs.selectOption({label:title});
  await selectTitle('one.mdx');
  await play.click();
  await page.locator('#attachBank').waitFor();
  await external.setInputFiles(companion([{name, data:bank}]));
  await page.waitForFunction(() => !pauseSong.disabled);
  await selectTitle('two.mdx');
  await play.click();
  await page.waitForFunction(() => !pauseSong.disabled);
  assert.ok(await choice.isHidden());
  await selectTitle('three.mdx');
  await play.click();
  await page.locator('#attachBank').waitFor();
  assert.ok(await choice.isHidden());

  await input.setInputFiles(songZip('duet.zip', ['left.mdx', 'right.mdx']));
  await play.click();
  await page.locator('#attachBank').waitFor();
  await external.setInputFiles(companion([{name:'a/' + name, data:bank}, {name:'b/' + name, data:bank}]));
  await choice.waitFor();
  await choice.selectOption({index:1});
  await page.waitForFunction(() => !pauseSong.disabled);
  await selectTitle('right.mdx');
  await play.click();
  await choice.waitFor();
  assert.equal(await choice.locator('option').count(), 3);
  await choice.selectOption({index:2});
  await page.waitForFunction(() => !pauseSong.disabled);
  await selectTitle('left.mdx');
  await play.click();
  await page.waitForFunction(() => !pauseSong.disabled);
  for (let copy=0; copy<2; copy++) {
    await input.setInputFiles(songZip('disc.zip', ['tune.mdx']));
    await page.waitForFunction(count =>
      Array.from(songs.options).filter(option => option.text.includes('tune.mdx')).length === count, copy+1);
  }
  await selectTitle('disc.zip/tune.mdx (1)');
  await selectTitle('disc.zip/tune.mdx (2)');
  const loose = {name:'tune.mdx', mimeType:'application/octet-stream', buffer:score};
  await input.setInputFiles(loose);
  await selectTitle('tune.mdx');
  await input.setInputFiles(loose);
  await selectTitle('tune.mdx (1)');
  await selectTitle('tune.mdx (2)');
  await selectTitle('right.mdx');
  await play.click();
  await page.waitForFunction(() => !pauseSong.disabled);

}
// Same basename, deliberately different YM2151 output. Six seconds lets us
// measure the signal after the old node has disconnected and the analyser has drained.
function switchFixture(keyOn) {
  const commands = [0x54, 0x20, 0xc7, 0x54, 0x28, 0x4a];
  for (const slot of [0, 8, 16, 24]) {
    commands.push(0x54, 0x40 + slot, 1, 0x54, 0x60 + slot, 32, 0x54, 0x80 + slot, 31);
  }
  commands.push(0x54, 8, keyOn ? 0x78 : 0);
  for (let second = 0; second < 6; second++) commands.push(0x61, 0x44, 0xac);
  commands.push(0x66);
  const bytes = Buffer.alloc(0x100 + commands.length);
  bytes.write('Vgm ');
  for (const [offset, value] of [[4, bytes.length-4], [8, 0x171], [0x18, 6*44100], [0x30, 4000000], [0x34, 0xcc]]) {
    bytes.writeUInt32LE(value, offset);
  }
  bytes.set(commands, 0x100);
  return bytes;
}
async function checkPcmKeyboard(page) {
  // A sustained sample makes an early stop distinguishable from its natural end.
  const header=Buffer.from(switchFixture(false).subarray(0,0x100));
  const commands=[0xb7,0,2];
  for(let i=0;i<12000;i++){
    commands.push(0xb7,1,i%16<8?0x44:0xcc);
    if(i%128===127)commands.push(0x61,128,0);
  }
  commands.push(0x61,0xff,0xff,0x61,0xff,0xff,0x61,0xff,0xff,0x66);
  header.writeUInt32LE(0,0x30);
  header.writeUInt32LE(8000000,0x90);
  header[0x94]=6; // 4-bit ADPCM, divide by 512.
  header.writeUInt32LE(header.length+commands.length-4,4);
  header.writeUInt32LE(3*65535+93*128,0x18);
  await page.locator('#songFile').setInputFiles({name:'key-gate.vgm',mimeType:'application/octet-stream',
    buffer:Buffer.concat([header,Buffer.from(commands)])});
  await page.locator('[data-tab=pcm]').click();
  await page.locator('#songs').selectOption({label:'key-gate.vgm'});
  await page.locator('#playSong').click();
  await page.waitForFunction(()=>Number(songSeek.value)>0.35);
  await page.locator('#pauseSong').click();
  await page.waitForFunction(()=>playSong.textContent==='Resume' && !trigger.disabled);
  const audible=expected=>page.waitForFunction(expected=>{
    const samples=new Float32Array(window.masterMeter.fftSize);
    window.masterMeter.getFloatTimeDomainData(samples);
    return (Math.max(...samples)-Math.min(...samples)>.002)===expected;
  },expected,{timeout:800});
  async function checkGate(){
    await page.keyboard.down('a');
    await audible(true);
    const key=page.locator('#keys [data-key="s"]');
    await key.hover();
    await page.mouse.down();
    await page.keyboard.up('a');
    await page.waitForTimeout(80);
    await audible(true);
    await page.mouse.up();
    await audible(false);
    await page.keyboard.down('a');
    await audible(true);
    await page.keyboard.up('a');
    await audible(false);
  }
  const position=await page.locator('#songTime').textContent();
  await checkGate();
  assert.equal(await page.locator('#songTime').textContent(),position);
  await page.locator('#stopSong').click();
  await page.waitForFunction(()=>!document.querySelector('#sampleFiles').inert);
  await checkGate();
}

async function checkSongSwitch(page) {
  const zip = createStoredZipBytes(['tone','quiet'].map(part => ({
    name:part+'/switch.vgm', data:switchFixture(part==='tone'),
  })));
  await page.locator('#songFile').setInputFiles({name:'switch.zip', mimeType:'application/zip', buffer:Buffer.from(zip)});
  for (const part of ['tone', 'quiet', 'tone']) {
    const label = 'switch.zip/'+part+'/switch.vgm';
    await page.locator('#songs').selectOption({label});
    assert.equal(await page.locator('#status').textContent(), 'Selected '+label);
    assert.equal(await page.locator('#songSeek').getAttribute('max'), '0');
    await page.locator('#playSong').click();
    await page.waitForFunction(label => document.querySelector('#status').textContent==='Loaded '+label && Number(songSeek.value) > 0.35, label);
    await page.waitForFunction(sounding => {
      const samples = new Float32Array(window.masterMeter.fftSize);
      window.masterMeter.getFloatTimeDomainData(samples);
      return samples.some(value => Math.abs(value)>0.001) === sounding;
    }, part==='tone');
    await page.waitForFunction(on =>
      document.querySelector('[data-tab=fm]').hasAttribute('data-chip-active')===on &&
      !document.querySelector('[data-tab=pcm]').hasAttribute('data-chip-active'), part==='tone');
  }
}
async function checkPsgAudition(page) {
  await page.locator('#songFile').setInputFiles({name:'audition.vgm',mimeType:'application/octet-stream',buffer:Buffer.from(x1PsgSong())});
  await page.locator('[data-tab=psg]').click();
  const overview=page.locator('#psgOverview');
  const readRows=()=>overview.locator('tbody tr').evaluateAll(rows=>rows.map(row=>Array.from(row.cells,c=>c.textContent)));
  assert.ok(await overview.isHidden());
  await page.locator('#showAllPsg').check();
  await page.locator('[data-tab=setting]').click();
  assert.ok(await page.locator('#settingShowAllPsg').isChecked());
  await page.locator('#settingShowAllPsg').uncheck();
  await page.locator('[data-tab=psg]').click();
  assert.ok(await overview.isHidden());
  await page.locator('#showAllPsg').check();
  await page.locator('#playSong').click();
  await page.waitForFunction(()=>Number(songSeek.value)>.3);
  const sounding=[
    ['A','On','On','Off','120','12','Off'],
    ['B','On','Off','On','180','9','Off'],
    ['C','On','On','On','200','0','On'],
  ];
  assert.deepEqual(await readRows(),sounding);
  await page.locator('#pauseSong').click();
  await page.waitForFunction(()=>playSong.textContent==='Resume' && !playSong.disabled);
  assert.deepEqual(await readRows(),sounding.map(([ch,,...params])=>[ch,'Off',...params]));
  const readNumber=id=>page.locator('#'+id+' .param-value').innerText();
  assert.equal(await readNumber('psgNoisePeriod'),'7');
  assert.equal(await readNumber('psgEnvPeriod'),'512');
  assert.equal(await readNumber('psgShape'),'0');
  const waitForSignal=sounding=>page.waitForFunction(expected=>{
    const samples=new Float32Array(window.masterMeter.fftSize);
    window.masterMeter.getFloatTimeDomainData(samples);
    return (Math.max(...samples)-Math.min(...samples)>.002)===expected;
  },sounding,{timeout:3000});
  for(const [ch,tone,noise,volume,envelope] of [['A',true,false,12,false],['B',false,true,9,false],['C',true,true,0,true]]){
    await page.locator('#psgChannels').getByRole('button',{name:ch,exact:true}).click();
    for(const [id,expected] of [['psgTone',tone],['psgNoise',noise],['psgEnv',envelope]])
      assert.equal(await page.locator('#'+id).getAttribute('aria-checked'),String(expected));
    assert.equal(await readNumber('psgVolume'),String(volume));
    await waitForSignal(false);
    await page.keyboard.down('q');
    await waitForSignal(true);
    await page.keyboard.up('q');
  }
  page.once('dialog',d=>d.accept('Captured C'));
  await page.locator('#savePsgPreset').click();
  const pausedRows=await readRows();
  await page.locator('#stopSong').click();
  assert.deepEqual(await readRows(),pausedRows);
  await page.locator('#fileSave').evaluate(b=>b.click());
  await page.reload();
  await page.locator('[data-tab=psg]').click();
  assert.ok(await overview.isVisible());
  await page.locator('#power').click();
  await page.locator('#psgChannels').getByRole('button',{name:'A',exact:true}).click();
  // Follow the local PSG port from the noise-period write on preset recall.
  await page.evaluate(()=>{
    const send=MessagePort.prototype.postMessage, regs=window.psgRegisters=Array(14).fill(0);
    let port;
    MessagePort.prototype.postMessage=function(message,...rest){
      if(Array.isArray(message)){
        for(const {method,args} of message){
          if(method!=='writeRegister') continue;
          if(args[0]===6 && !port) port=this;
          if(this===port && args[0]<14) regs[args[0]]=args[1];
        }
      }
      return send.call(this,message,...rest);
    };
  });
  await page.locator('#psgPreset').selectOption('/presets/Captured C.psg.json');
  assert.equal(await page.locator('#psgEnv').getAttribute('aria-checked'),'true');
  assert.equal(await readNumber('psgVolume'),'0');
  await waitForSignal(false);
  await page.keyboard.down('q');
  await waitForSignal(true);
  const keyboardRows=await readRows();
  assert.equal(keyboardRows[0][1],'On');
  const keyboardRegs=await page.evaluate(()=>window.psgRegisters.slice());
  const note=await page.locator('#keys [data-key="q"] span').textContent();
  await page.keyboard.up('q');
  page.once('dialog',d=>d.accept());
  await page.locator('#psgLoop').evaluate(b=>b.click());
  const editor=page.locator('#editor');
  assert.match(await editor.inputValue(),/psg\.loadPreset\(0, "\/presets\/Captured C\.psg\.json"\)/);
  await editor.evaluate((el,note)=>{
    el.value=el.value.replace('["C4", "E4", "G4", "E4"]',JSON.stringify([note])).replace('beat(0.4)','beat(4)');
  },note);
  assert.equal(await page.evaluate(()=>window.psgRegisters[8]),0);
  await page.locator('#run').click();
  await page.waitForFunction(()=>window.psgRegisters[8]===16 || /error|invalid|not found|declared/i.test(document.querySelector('#status').textContent));
  assert.equal(await page.evaluate(()=>window.psgRegisters[8]),16,await page.locator('#status').innerText());
  await waitForSignal(true);
  assert.deepEqual(await page.evaluate(()=>window.psgRegisters.slice()),keyboardRegs);
  await page.locator('[data-tab=psg]').click();
  assert.deepEqual(await readRows(),keyboardRows);
  await page.locator('[data-tab=code]').click();
  await page.locator('#stop').click();
  await waitForSignal(false);
  await editor.evaluate(el=>{
    el.value=`const state=await psg.captureState();
if(state.type!==16 || state.clock!==2000000) throw Error("Unexpected X1 PSG profile");
const plan=psg.build(b=>{
  b.atSample(37).setVoice(0,{tone:true,noise:false,volume:12,envelope:false});
  b.noteOn(0,"C4");
  b.atSample(4837).keyOff(0);
},{referenceSampleRate:48000});
const trace=await psg.compile(plan,{initialState:state});
const gates=trace.filter(w=>w.register===8);
if(Math.round(gates[0].offsetSeconds*48000)!==37 || Math.round(gates.at(-1).offsetSeconds*48000)!==4837 || gates.at(-1).value!==0)
  throw Error("Unexpected compiled gate offsets");
const receipt=await psg.schedule(plan,{name:"pulse",repeatSeconds:.25});
if(!receipt.staged || receipt.name!=="pulse") throw Error("Missing schedule receipt");`;
  });
  await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='PSG schedule applied');
  await waitForSignal(true);
  await waitForSignal(false);
  await waitForSignal(true);
  const pulseSource=await editor.inputValue();
  await editor.evaluate(el=>{el.value='await psg.clearSchedule("pulse");';});
  await page.locator('#applyCode').click();
  await waitForSignal(false);
  await editor.evaluate((el,source)=>{el.value=source;},pulseSource);
  await page.locator('#applyCode').click();
  await waitForSignal(true);
  await page.locator('#stop').click();
  await waitForSignal(false);
  // Monitor across two repeat intervals to catch a reservation surviving Stop.
  await checkStoppedMeter(page,.5);
  await page.locator('#synthMode').click();
  await page.locator('[data-tab=fm]').click();
}
async function checkStoppedMeter(page,seconds){
  assert.ok(await page.evaluate(async seconds=>{
    const meter=window.masterMeter, samples=new Float32Array(meter.fftSize), end=performance.now()+seconds*1000;
    while(performance.now()<end){
      meter.getFloatTimeDomainData(samples);
      if(Math.max(...samples)-Math.min(...samples)>.002) return false;
      await new Promise(resolve=>setTimeout(resolve,16));
    }
    return true;
  },seconds));
}
async function checkOpmSchedule(page){
  await page.locator('#stopSong').evaluate(b=>b.click());
  const voice=['@:0 Timed bell','LFO: 0 0 0 0 0','CH: 192 0 7 0 0 64 0',
    ...['M1','C1','M2','C2'].map(op=>op+': 31 0 0 15 0 20 0 1 0 0 0')].join('\n');
  await page.locator('#voiceFile').setInputFiles({name:'timed.opm',mimeType:'text/plain',buffer:Buffer.from(voice)});
  await page.locator('[data-path="/presets/timed.opm"]').waitFor({state:'attached'});
  await page.locator('#codeMode').click();
  await page.locator('[data-tab=code]').click();
  const source=`await opm.loadVoice(0,"/presets/timed.opm");
await opm.loadVoice(1,"/presets/timed.opm");
const duet=opm.build(r=>r.atSample(37).noteOn(0,"C4").atSample(2400).noteOn(1,"G4")
  .atSample(4800).keyOff(0).atSample(7200).keyOff(1),{referenceSampleRate:48000});
const gates=(await opm.compile(duet)).filter(w=>w.register===8).map(w=>w.value);
if(gates.join(",")!=="64,65,0,1") throw Error("Incorrect saved operator masks "+gates);
await opm.schedule(duet,{name:"duet",repeatSeconds:.3});`;
  const editor=page.locator('#editor');
  const runSource=async(text,button)=>{
    await editor.evaluate((el,value)=>{el.value=value;},text);
    await page.locator(button).click();
  };
  await runSource(source,'#run');
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='FM schedule applied');
  const hear=expected=>page.waitForFunction(expected=>{
    const meter=window.masterMeter, samples=new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(samples);
    return (Math.max(...samples)-Math.min(...samples)>.002)===expected;
  },expected);
  await hear(true);
  await runSource('await opm.clearSchedule("duet");','#applyCode');
  await hear(false);
  await runSource(source,'#applyCode');
  await hear(true);
  await page.locator('#stop').click();
  await hear(false);
  await checkStoppedMeter(page,.65);
  const bassAndKick=source+`
const kick=adpcm.build(r=>r.atSample(37).play().atSample(2400).stop(),{referenceSampleRate:48000});
const hits=await adpcm.compile(kick);
if(hits[0].method!=="play" || Math.round(hits[0].offsetSeconds*48000)!==37) throw Error("Incorrect kick timing");
await adpcm.schedule(kick,{name:"kick",repeatSeconds:.3});`;
  await runSource(bassAndKick,'#run');
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Sample schedule applied');
  await hear(true);
  await runSource('await opm.clearSchedule("duet");await adpcm.clearSchedule("kick");','#applyCode');
  await hear(false);
  await checkStoppedMeter(page,.65);
  await runSource(bassAndKick,'#applyCode');
  await hear(true);
  await page.locator('#stop').click();
  await hear(false);
  await checkStoppedMeter(page,.65);
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#demoCassette').evaluate(button=>button.click());
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Bass, melody and kick demo ready');
  await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Sample schedule applied');
  await hear(true);
  const demo=await editor.inputValue();
  const edited=demo.replace('["G4", "Eb4", "F4", "D4"]','["D5", "G4", "Eb4", "F4"]');
  assert.notEqual(demo,edited);
  await page.locator('#status').evaluate(el=>{el.textContent='';});
  await runSource(edited,'#applyCode');
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Sample schedule applied');
  await hear(true);
  await page.locator('#stop').click();
  await hear(false);
  await checkStoppedMeter(page,.65);
}
const root = fileURLToPath(new URL('../docs/', import.meta.url));
const types = {'.html':'text/html', '.js':'text/javascript', '.wasm':'application/wasm', '.css':'text/css'};
const server = createServer(async (req, res) => {
  try {
    const file = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    assert.ok(file.startsWith(resolve(root) + sep));
    const bytes = await readFile(file);
    res.writeHead(200, {'Content-Type':types[extname(file)] || 'application/octet-stream'}).end(bytes);
  } catch { res.writeHead(404).end(); }
});
await new Promise((done, reject) => server.once('error', reject).listen(0, '127.0.0.1', done));
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(() => {
        const createGain = AudioContext.prototype.createGain;
        AudioContext.prototype.createGain = function () {
          const gain = createGain.call(this);
          if (!window.masterMeter) {
            window.masterMeter = this.createAnalyser();
            gain.connect(window.masterMeter);
          }
          return gain;
        };
      });
      await page.goto('http://127.0.0.1:' + server.address().port + '/synth-x-fm2151/index.html');
      await page.locator('#songFile').setInputFiles(files);
      await page.locator('#playSong').click();
      await page.waitForFunction(() => !pauseSong.disabled && Number(songSeek.max) > 18);
      await page.locator('#pauseSong').click();
      await page.waitForFunction(() => playSong.textContent === 'Resume' && !playSong.disabled);
      const scrub = values => page.locator('#songSeek').evaluate((slider, values) => {
        for (const value of values) {
          if (slider.disabled) throw Error('Slider disabled during scrub');
          slider.value = value;
          slider.dispatchEvent(new Event('input'));
          slider.dispatchEvent(new Event('change'));
        }
      }, values);
      await scrub([17, 7, 12]);
      await page.waitForFunction(() => !playSong.disabled && playSong.textContent === 'Resume' && Number(songSeek.value) === 12);
      const before = await page.locator('#songTime').textContent();
      await page.locator('#songSeek').evaluate(slider => {
        slider.value = 4;
        slider.dispatchEvent(new Event('input'));
        slider.dispatchEvent(new Event('pointercancel'));
      });
      assert.equal(await page.locator('#songSeek').inputValue(), '12');
      assert.equal(await page.locator('#songTime').textContent(), before);
      await page.locator('#playSong').click();
      await page.waitForFunction(() => !pauseSong.disabled);
      await scrub([17, 7]);
      await page.waitForFunction(() => !pauseSong.disabled && Number(songSeek.value) >= 7 && Number(songSeek.value) < 9);
      await page.evaluate(() => {
        songSeek.value = 17;
        songSeek.dispatchEvent(new Event('change'));
        stopSong.click();
      });
      assert.equal(await page.locator('#songSeek').inputValue(), '0');
      assert.equal(await page.locator('#songTime').textContent(), '');
      assert.ok(await page.locator('#songSeek').isDisabled());
      await page.locator('#playSong').click();
      await page.waitForFunction(() => !pauseSong.disabled && Number(songSeek.value) > 0 && Number(songSeek.value) < 2);
      if (/\.mdx$/i.test(files[0]) && files.length === 2) {
        await checkBankSelection(page, ...files);
        console.log(engine.name(), 'passed same-folder, ambiguous, remembered and missing PDX selection');
      }
      await checkPcmKeyboard(page);
      await checkPsgAudition(page);
      await checkSongSwitch(page);
      await page.locator('[data-tab=pcm]').click();
      await page.locator('#trigger').click();
      await page.locator('#sourceTabs:has([data-tab=fm][data-chip-active]) [data-tab=pcm][data-chip-active]').waitFor();
      await page.locator('[data-tab=pcm][data-chip-active]').waitFor({state:'detached'});
      await page.locator('#stopSong').click();
      await page.locator('[data-tab=fm][data-chip-active]').waitFor({state:'detached'});
      const presets=page.locator('#opmFiles .file-entry');
      const channelPresets=await presets.count();
      assert.equal(channelPresets,9);
      assert.equal(await page.locator('#projectVoices option[value$=".psg.json"]').count(),0);
      await page.locator('#songFiles .file-entry').filter({hasText:'switch.vgm'}).first().evaluate(b=>b.click());
      await page.locator('#importSongOpm').click();
      await page.waitForFunction(n=>document.querySelector('#opmFiles').childElementCount>n,channelPresets);
      const savedCount=await page.locator('#songFiles .file-entry').count();
      const download=page.waitForEvent('download');
      await page.locator('#exportCassette').evaluate(b=>b.click());
      const saved=await (await download).path();
      await page.reload();
      await page.waitForFunction(n=>document.querySelector('#songFiles').childElementCount===n,savedCount);
      page.once('dialog',d=>d.accept());
      await page.locator('#cassetteFile').setInputFiles(saved);
      await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Imported '));
      assert.equal(await page.locator('#songFiles .file-entry').count(),savedCount);
      await page.locator('[data-path="/presets/Captured C.psg.json"]').evaluate(b=>b.click());
      assert.equal(await page.locator('#psgEnv').getAttribute('aria-checked'),'true');
      assert.equal(await page.locator('#psgNoisePeriod .param-value').innerText(),'7');
      assert.equal(await page.locator('#psgShape .param-value').innerText(),'0');
      if (/\.mdx$/i.test(files[0])) {
        await page.locator('#songFiles .file-entry').first().click();
        const before=await presets.count();
        await page.locator('#importSongOpm').click();
        await page.waitForFunction(n=>document.querySelector('#opmFiles').childElementCount>n,before);
        await page.locator('#playSong').click();
        await page.waitForFunction(()=>!pauseSong.disabled);
      }
      await checkOpmSchedule(page);
      assert.deepEqual(errors, []);
      console.log(engine.name(), 'passed paused and playing scrubs, cancelled drag, stop and restart');
    } finally { await browser.close(); }
  }
} finally { server.close(); }
