import {unzipSync} from '../docs/playground/vendor/fflate.js';
import {validateVsuPatch} from '../docs/synth-vsu/patch.js';
import {analyzerMuteFixture} from '../test/helpers/analyzer_mute_fixture.mjs';
import {wonderSwanSweepFixture} from '../test/helpers/wonderswan_sweep_fixture.mjs';
import {nesPulseSweepFixture} from '../test/helpers/nes_pulse_sweep_fixture.mjs';
import {nesTriangleGateFixture} from '../test/helpers/nes_triangle_gate_fixture.mjs';
import {nesNoiseLengthFixture} from '../test/helpers/nes_noise_length_fixture.mjs';
import {nesPulseLengthFixture} from '../test/helpers/nes_pulse_length_fixture.mjs';
// SPDX-License-Identifier: BSD-3-Clause
import {dmgLengthFixture} from '../test/helpers/dmg_length_fixture.mjs';
import {dmgSweepFixture} from '../test/helpers/dmg_sweep_fixture.mjs';
import {fdsModulationFixture} from '../test/helpers/fds_modulation_fixture.mjs';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {extname,resolve,join,dirname,sep} from 'node:path';
import {gzipSync} from 'node:zlib';
import {tmpdir} from 'node:os';
import {chromium} from 'playwright';
import {createScspSsfPlaybackFixture} from '../test/helpers/scsp_ssf_fixture.mjs';
import {createPsfPlaybackFixture} from '../test/helpers/spu_psf_playback_fixture.mjs';
import {buildScspSongDemo} from '../docs/synth-scsp/song_source.js';
const root = resolve(process.argv[2] || 'docs'), work = await mkdtemp(join(tmpdir(),'console-songs-'));
const server = createServer(async (req,res) => {
  try {
    const file = resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
    if (!file.startsWith(root+sep)) throw Error();
    const bytes = await readFile(file);
    res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.wasm':'application/wasm','.css':'text/css'})[extname(file)] || 'application/octet-stream');
    res.end(bytes);
  } catch {res.writeHead(404).end();}
});
let browser;
try {
  await new Promise((ok,fail) => server.once('error',fail).listen(0,'127.0.0.1',ok));
  browser = await chromium.launch({headless:true});
  const page = await browser.newPage();
  page.on('pageerror',error=>console.error(error));
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function(destination,...args) {
      if (destination === this.context.destination) {
        const meter = this.context.createAnalyser();
        connect.call(this,meter);
        window.testMeter = meter;
        (window.testMeters ??= []).push(meter);
      }
      return connect.call(this,destination,...args);
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function(...args) {
      if (this.buffer) window.testPreviewDuration = this.buffer.duration;
      for (const sample of this.buffer?.getChannelData(0) || []) window.testPeak = Math.max(window.testPeak || 0,Math.abs(sample));
      return start.apply(this,args);
    };
  });
  await page.goto('http://127.0.0.1:'+server.address().port+(process.argv[2] ? '/' : '/vgm_analyzer/')+'index.html');
  const play = page.locator('#playButton'), pause = page.locator('#pauseButton'), stop = page.locator('#stopButton');
  // Hold the browser's file read as it would be for a cloud-backed file.
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function() {
      if (this.name === 'slow.vgm') {
        File.prototype.arrayBuffer = read;
        await new Promise(resolve => {window.finishFileRead = resolve;});
      }
      return read.call(this);
    };
  });
  assert.equal(await page.getByRole('tab',{name:'Basic',exact:true}).getAttribute('aria-selected'),'true');
  assert(await page.getByRole('tab',{name:'VGM',exact:true}).isDisabled());
  const setting = page.getByRole('tab',{name:'Setting',exact:true});
  await setting.click();
  await page.locator('#settingPanel #prefetchFactorSelect').selectOption('1.5');
  await page.locator('#settingPanel #workletQueueSelect').selectOption('3');
  await page.locator('#playlistTab').click();
  assert.equal(await page.locator('#playlistPanel :is(#playButton,#playbackSeek,#playbackFade,#prefetchFactorSelect)').count(),0);
  assert(await page.locator('#dockPlayPane #playbackFade').isVisible());
  async function chooseFromBasic(name, files) {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('tabpanel',{name:'Basic'}).getByRole('button',{name,exact:true}).click(),
    ]);
    await chooser.setFiles(files);
  }
  const tabsTop = () => page.locator('#outputTabs').evaluate(el => el.getBoundingClientRect().top + window.scrollY);
  const initialTop = await tabsTop();
  await chooseFromBasic('Select files…',{name:'slow.vgm',mimeType:'application/octet-stream',buffer:Buffer.from('invalid')});
  const indicator = page.locator('#fileLoadProgress');
  await indicator.filter({hasText:'Reading slow.vgm'}).waitFor();
  assert.equal(await tabsTop(),initialTop);
  await page.evaluate(() => window.finishFileRead());
  await indicator.waitFor({state:'hidden'});
  assert.equal(await tabsTop(),initialTop);
  assert.match(await page.locator('#headerOutput').textContent(),/Failed to (decode|parse)/);
  assert(await page.locator('#playlistPanel').isVisible());
  assert(await page.locator('#parsedOutputTab').isDisabled());
  for(const chip of ['ym2151','ymf262','ym2413','ym3526','ym3812','gameboy','nes','ay8910','msx']){
    const name=chip+'-two-tones.vgm';
    await page.locator('#fileInput').setInputFiles({name,mimeType:'application/octet-stream',buffer:analyzerMuteFixture(chip)});
    await page.locator('#status').filter({hasText:'Parsed '+name}).waitFor({state:'attached'});
    const channels=page.locator('#dockChannels');
    if(!await channels.evaluate(el=>el.open))await channels.locator('summary').click();
    const names=chip==='msx'?['AY A','Y8950 CH1']:chip==='ay8910'?['CH A','CH B']:['CH1','CH2'];
    const buttons=names.map(name=>channels.getByRole('button',{name,exact:true}));
    // Compare each fundamental at the master output to its own unmuted level.
    async function checkChannels(enabled,reference){
      for(let ch=0;ch<2;ch++){
        assert.equal(await buttons[ch].getAttribute('aria-pressed'),String(enabled[ch]),chip+' '+names[ch]);
        assert.equal(await buttons[ch].evaluate(el=>el.classList.contains('is-muted')),!enabled[ch]);
      }
      const handle=await page.waitForFunction(({enabled,reference})=>{
        const meter=window.testMeter;
        if(!meter)return false;
        meter.fftSize=4096;meter.smoothingTimeConstant=0;
        const bins=new Float32Array(meter.frequencyBinCount);
        meter.getFloatFrequencyData(bins);
        const peaks=[220,554].map(hz=>{
          const center=hz*meter.fftSize/meter.context.sampleRate;
          return Math.max(...bins.slice(Math.floor(center*.92),Math.ceil(center*1.08)+1));
        });
        const matches=peaks.every((db,i)=>{
          if(!reference)return db>-70;
          const delta=db-reference[i];
          return enabled[i]?delta>-8:delta< -22;
        });
        return matches && peaks;
      },{enabled,reference},{timeout:6000,polling:40}).catch(error=>{throw Error(chip+' '+enabled+': '+error.message);});
      try{return await handle.jsonValue();}finally{await handle.dispose();}
    }
    for(const button of buttons)await button.waitFor();
    await play.click();
    const reference=await checkChannels([true,true],null);
    await buttons[0].click();await checkChannels([false,true],reference);
    await buttons[1].click();await checkChannels([false,false],reference);
    await buttons[0].click();await checkChannels([true,false],reference);
    await buttons[1].click();await checkChannels([true,true],reference);
    await stop.click();
    console.log(chip+' two-tone dock mutes and restored output passed');
  }
  // The same four voice controls work with and without the CPS-1 FM chip.
  for (const fmClock of [0,3579545]) {
    const header = Buffer.alloc(256);
    header.write('Vgm '); header.writeUInt32LE(0x171,8); header.writeUInt32LE(204,0x34);
    header.writeUInt32LE(fmClock,0x30); header.writeUInt32LE(1000000,0x98);
    const wave = Buffer.alloc(8192,0x17);
    wave.set([0,4,0,0,31,255]);
    const block = Buffer.alloc(15);
    block.set([0x67,0x66,0x8b]); block.writeUInt32LE(wave.length+8,3); block.writeUInt32LE(wave.length,7);
    const bytes = Buffer.concat([header,block,wave,Buffer.from([0xb8,0,128,0xb8,0,0xf0,0x61,255,255,0x66])]);
    bytes.writeUInt32LE(bytes.length-4,4);
    const name = fmClock ? 'cps1-voices.vgm' : 'oki-voices.vgm';
    await page.locator('#fileInput').setInputFiles({name,mimeType:'application/octet-stream',buffer:bytes});
    await page.locator('#status').filter({hasText:'Parsed '+name}).waitFor({state:'attached'});
    const voices = page.locator('#dockChannels [data-monitor-toggle-kind="oki6295-voice"]');
    assert.equal(await voices.count(),4);
    await play.click();
    await voices.nth(1).click();
    assert.equal(await voices.nth(1).getAttribute('aria-pressed'),'false');
    const all = page.locator('#dockChannels [aria-label="OKIM6295 All"]');
    await all.click(); await all.click();
    assert.equal(await voices.nth(1).getAttribute('aria-pressed'),'false');
    await voices.nth(1).click();
    assert.equal(await voices.nth(1).getAttribute('aria-pressed'),'true');
    await stop.click();
  }
  await page.locator('#dockChannels > summary').click();
  const ssf = createScspSsfPlaybackFixture(), psf = createPsfPlaybackFixture();
  const elapsed = await page.evaluate(async ({image,prefix}) => {
    const {createScspSsfEngine} = await import(prefix+'synth-scsp/scsp_ssf_engine.js');
    const ram = new Uint8Array(512*1024); ram.set(image);
    const totalSamples = 441000, start = performance.now();
    const worker = await createScspSsfEngine({ram,totalSamples});
    try {
      for (let frame=0;frame<totalSamples;frame+=2048) await worker.process(Math.min(2048,totalSamples-frame));
    } finally {worker.dispose();}
    return Math.round(performance.now()-start);
  },{image:Array.from(ssf.image),prefix:process.argv[2]?'./':'../'});
  console.log('SSF Worker startup and 10 seconds of fast-forward:',elapsed,'ms');
  const files = {'a.ssf':ssf.standalone,'b.psf':psf.standalone,'c.minissf':ssf.mini,'d.minipsf':psf.mini,
    'lib/driver.ssflib':ssf.library,'lib/driver.psflib':psf.library};
  for (const [name,bytes] of Object.entries(files)) {
    await mkdir(dirname(join(work,name)),{recursive:true});
    await writeFile(join(work,name),bytes);
  }
  await chooseFromBasic('Select folder…',work);
  const tracks = page.locator('#playlistList button');
  await tracks.nth(3).waitFor();
  await page.waitForFunction(() => !document.querySelector('#parsedOutputTab').disabled);
  assert.deepEqual(await tracks.allTextContents(),['a.ssf','b.psf','c.minissf','d.minipsf']);
  const channelSummary = page.locator('#dockChannels > summary');
  assert(await page.locator('#monitorToggles button').first().isHidden());
  assert(await play.isVisible());
  await channelSummary.press('Enter');
  await page.locator('#monitorToggles button').first().waitFor();
  // Sample after the Analyzer's master/FX output, including renderer lookahead.
  const checkOutput = audible => page.waitForFunction(expected => {
    if (!window.testMeter) return false;
    const pcm = new Float32Array(2048);
    window.testMeter.getFloatTimeDomainData(pcm);
    return (Math.max(...pcm)-Math.min(...pcm) > .0001) === expected;
  },audible,{timeout:5000,polling:10});
  async function checkConsoleMixer(count) {
    const buttons = page.locator('#monitorToggles button');
    assert.equal(await buttons.count(),count);
    assert.equal(await buttons.first().getAttribute('aria-pressed'),'true');
    // The fixtures sound on CH1. Muting the highest physical CH first also
    // exercises SCSP slot 32 (the sign bit) and mute state before Play.
    await buttons.last().click();
    await play.click();
    await checkOutput(true);
    if (count === 32) {
      await page.waitForSelector('#monitorToggles [data-scsp-slot="0"].is-key-on',{state:'attached'});
      assert.equal(await buttons.last().getAttribute('class').then(cls => cls.includes('is-key-on')),false);
      await page.locator('#operatorInfoTab').click();
      const slots = page.locator('#scspSlotPanel');
      await slots.getByRole('button', {name:'Slot 1',exact:true}).click();
      await slots.locator('dt').filter({hasText:'Sample start'}).waitFor();
      assert.equal(await slots.getByRole('button').count(),32);
      await pause.click();
      await play.filter({hasText:'Resume'}).waitFor();
      const first = await slots.locator('dl').innerText();
      await slots.getByRole('button',{name:'Slot 32', exact:true}).click();
      assert.notEqual(await slots.locator('dl').innerText(),first);
      await slots.getByRole('button',{name:'Slot 1', exact:true}).click();
      assert.equal(await slots.locator('dl').innerText(),first);
      const overview=slots.getByRole('checkbox',{name:'Show all waveforms'});
      assert.equal(await overview.isChecked(),false);
      await overview.check();
      const preview=slots.getByLabel('Slot 1 PCM preview');
      await preview.waitFor();
      assert.equal(await slots.locator('tbody tr').count(),32);
      const image=await preview.evaluate(canvas=>canvas.toDataURL());
      for(const seconds of [.2,.1]){
        await movePosition(seconds);
        await page.waitForFunction(ticks=>!document.querySelector('#playbackSeek').disabled &&
          +document.querySelector('#playbackSeek').value===ticks,Math.round(seconds*44100));
        await preview.waitFor();
        assert.equal(await preview.evaluate(canvas=>canvas.toDataURL()),image);
      }
      await overview.uncheck();
      await page.locator('#playlistTab').click();
      await play.click();
    }
    if (count === 24) {
      await page.locator('#operatorInfoTab').click();
      const voices = page.locator('#spuVoicePanel');
      assert.equal(await voices.getByRole('button').count(),24);
      await voices.locator('button.is-key-on').first().waitFor();
      const audition = voices.getByLabel('Listen to selected voice (dry)');
      await audition.check();
      await voices.getByRole('button',{name:'CH2',exact:true}).click();
      await checkOutput(false);
      assert.equal(await buttons.first().getAttribute('aria-pressed'),'true');
      await voices.getByRole('button',{name:'CH1',exact:true}).click();
      await checkOutput(true);
      await audition.uncheck();
      await pause.click();
      await play.filter({hasText:'Resume'}).waitFor();
      const first = await voices.locator('dl').innerText();
      assert(first.includes('ADSR1 / ADSR2'));
      await voices.getByRole('button',{name:'CH24',exact:true}).click();
      assert.notEqual(await voices.locator('dl').innerText(),first);
      await voices.getByRole('button',{name:'CH1',exact:true}).click();
      assert.equal(await voices.locator('dl').innerText(),first);
      const overview = voices.getByRole('checkbox',{name:'Show all waveforms'});
      assert.equal(await overview.isChecked(),false);
      assert.equal(await voices.locator('table').count(),0);
      await overview.check();
      const preview = voices.getByLabel('Voice 1 ADPCM preview');
      await preview.waitFor();
      assert.equal(await voices.locator('tbody tr').count(),24);
      assert.match(await voices.locator('tbody tr').first().innerText(),/2000/);
      const captured = await preview.evaluate(canvas=>canvas.toDataURL());
      await movePosition(.5);
      await preview.waitFor();
      assert.equal(await preview.evaluate(canvas=>canvas.toDataURL()),captured);
      await overview.uncheck();
      await page.locator('#playlistTab').click();
      await play.click();
    }
    await buttons.first().click();
    assert.equal(await buttons.first().getAttribute('aria-pressed'),'false');
    await checkOutput(false);
    if (count === 32) await page.waitForSelector('#monitorToggles .is-muted.is-key-on',{state:'attached'});
    await buttons.first().click();
    assert.equal(await buttons.first().getAttribute('aria-pressed'),'true');
    await checkOutput(true);
    const effects = page.locator('#dockEffectPane');
    await page.locator('#dockEffectTab').click();
    await effects.locator('#effectEnabled').click();
    await effects.locator('#effectGain').evaluate(el => {el.value=0; el.dispatchEvent(new Event('input'));});
    await checkOutput(false);
    await effects.locator('#effectEnabled').click();
    await checkOutput(true);
    await page.locator('#dockPlayTab').click();
    await stop.click();
    if (count === 32) await page.waitForFunction(() => !document.querySelector('[data-scsp-slot].is-key-on'));
  }
  function movePosition(seconds) {
    const range = page.locator('#playbackSeek');
    return range.evaluate((input, ticks) => {
        if (input.disabled) throw Error('Position control is disabled');
        input.value = ticks;
        input.dispatchEvent(new Event('input'));
        input.dispatchEvent(new Event('change'));
      },seconds*44100);
  }
  async function checkSeek() {
    await play.click();
    await checkOutput(true);
    await pause.click();
    await play.filter({hasText:'Resume'}).waitFor();
    await movePosition(.5);
    await page.waitForFunction(() => {
      const range = document.querySelector('#playbackSeek');
      return !range.disabled && range.value === '22050' && !document.querySelector('#playButton').disabled;
    });
    await checkOutput(false);
    await play.click();
    await checkOutput(true);
    const voice = page.locator('#monitorToggles button').first();
    await voice.click();
    await checkOutput(false);
    await page.locator('#dockEffectTab').click();
    await page.locator('#effectEnabled').click();
    await page.locator('#effectGain').evaluate(el => {el.value=0; el.dispatchEvent(new Event('input'));});
    await movePosition(.1);
    await page.waitForFunction(() => {
      const range = document.querySelector('#playbackSeek');
      return !range.disabled && +range.value > 4410 && !document.querySelector('#pauseButton').disabled;
    });
    assert.equal(await voice.getAttribute('aria-pressed'),'false');
    await checkOutput(false);
    await page.locator('#dockPlayTab').click();
    await voice.click();
    await page.locator('#dockEffectTab').click();
    assert.equal(await page.locator('#effectEnabled').getAttribute('aria-pressed'),'true');
    await checkOutput(false);
    await page.locator('#effectEnabled').click();
    await checkOutput(true);
    await page.locator('#dockPlayTab').click();
    await stop.click();
  }
  async function checkWav(hasChord = false) {
    const volume = page.locator('#dockVolumeRange');
    const level = n => volume.evaluate((el,value) => {el.value=value; el.dispatchEvent(new Event('input'));},n);
    const mutes = mode => page.evaluate(mode => {
      const buttons = () => document.querySelectorAll('#monitorToggles button');
      for (let i=0;i<buttons().length;i++) {
        const muted = mode === 'all' || (mode === 'solo' && i !== 0);
        if ((buttons()[i].getAttribute('aria-pressed') === 'false') !== muted) buttons()[i].click();
      }
    },mode);
    const save = async () => {
      await page.locator('#exportTab').click();
      await page.locator('#exportWavButton').click();
      await page.locator('#wavMaxSecondsInput').fill('1');
      const pending = page.waitForEvent('download',{timeout:10000});
      await page.locator('#wavExportDialog [value=export]').click();
      const download = await pending.catch(async error => {throw Error(await page.locator('#wavExportStatus').textContent(),{cause:error});});
      const bytes = await readFile(await download.path());
      assert.equal(bytes.toString('ascii',0,4),'RIFF');
      assert.equal(bytes.readUInt32LE(24),44100);
      assert.equal(bytes.readUInt16LE(22),2);
      assert.equal(bytes.length,44+44100*4);
      await page.locator('#playlistTab').click();
      return bytes;
    };
    await movePosition(.5);
    await play.filter({hasText:'Resume'}).waitFor();
    await level(100); await mutes('none');
    const full = await save();
    assert(full.subarray(44).some(v=>v));
    await page.locator('#dockEffectTab').click();
    await page.locator('#effectEnabled').click(); // Effect gain is zero from checkSeek.
    assert.ok((await save()).equals(full),'WAV export bypasses FX');
    await mutes('solo');
    const solo = await save();
    assert.equal(solo.equals(full), !hasChord, 'solo keeps only the first voice');
    await level(50);
    const half = await save();
    for (let i=44;i<full.length;i+=2) assert(Math.abs(2*half.readInt16LE(i)-solo.readInt16LE(i))<=2);
    await mutes('all');
    assert((await save()).subarray(44).every(v=>v===0));
    assert.equal(await page.locator('#playbackSeek').inputValue(),'22050');
    assert.equal(await play.textContent(),'Resume');
    await level(100); await mutes('none'); await page.locator('#effectEnabled').click();
    await page.locator('#dockPlayTab').click();
    await stop.click();
  }
  async function playAudible() {
    await page.evaluate(()=>window.testPeak=0);
    await play.click({timeout:5000});
    await page.waitForFunction(()=>window.testPeak > 0.00001,null,{timeout:5000});
    await pause.click();
    await play.filter({hasText:'Resume'}).waitFor();
    await play.click();
    await stop.click();
  }
  for (let index=0; index<4; index++) {
    if (index) {
      await tracks.nth(index).click();
      await pause.click();
      await stop.click();
    }
    await playAudible();
    if (index !== 3) await checkConsoleMixer(index === 1 ? 24 : 32);
    await checkSeek();
    await checkWav();
    console.log(await tracks.nth(index).textContent());
  }
  // A caller-selected duration bounds an untimed PSF without borrowing its playing core.
  const untimed = Buffer.from(Buffer.from(psf.standalone).toString('latin1').replace('length=0:04','unused=0:04'),'latin1');
  await page.locator('#fileInput').setInputFiles({name:'untimed.psf',mimeType:'application/octet-stream',buffer:untimed});
  await play.click();
  await checkOutput(true);
  await page.locator('#exportTab').click();
  await page.locator('#exportWavButton').click();
  assert.equal(await page.locator('#wavMaxSecondsInput').inputValue(),'120');
  await page.locator('#wavMaxSecondsInput').fill('2');
  const before = Number(await page.locator('#playbackSeek').inputValue());
  const saving = page.waitForEvent('download',{timeout:15000});
  await page.locator('#wavExportDialog [value=export]').click();
  const saved = await saving;
  await page.locator('#playlistTab').click();
  assert.equal(saved.suggestedFilename(),'untimed.wav');
  assert.equal((await readFile(await saved.path())).length,44+2*44100*4);
  await page.waitForFunction(ticks => !document.querySelector('#pauseButton').disabled &&
    +document.querySelector('#playbackSeek').value > ticks,before);
  await stop.click();
  await page.locator('#consoleFolder').setInputFiles(work);
  await tracks.nth(3).waitFor();
  // Carry active FX into the next audio context at the natural SSF and PSF ends.
  await page.locator('#dockEffectTab').click();
  await page.locator('#effectEnabled').click();
  await tracks.first().click();
  await page.waitForFunction(() => document.querySelector('#playlistList [aria-current="true"]')?.textContent === 'b.psf');
  await page.waitForFunction(() => document.querySelectorAll('#monitorToggles button').length === 24 && !document.querySelector('#pauseButton').disabled);
  assert.equal(await page.locator('#effectEnabled').getAttribute('aria-pressed'),'true');
  await checkOutput(false);
  await page.locator('#effectEnabled').click();
  await checkOutput(true);
  await page.waitForFunction(() => document.querySelector('#playlistList [aria-current="true"]')?.textContent === 'c.minissf');
  await page.locator('#dockPlayTab').click();
  await stop.click();
  await page.locator('#fileInput').setInputFiles({name:'original.vgm',mimeType:'application/octet-stream',buffer:Buffer.from(buildScspSongDemo())});
  await playAudible();
  await checkConsoleMixer(32);
  await play.click();
  await pause.click();
  for (const [seconds, keyed] of [[.2,true],[.3,false]]) {
    await movePosition(seconds);
    await page.waitForFunction(({seconds,keyed}) =>
      !document.querySelector('#playbackSeek').disabled &&
      +document.querySelector('#playbackSeek').value === Math.round(seconds*44100) &&
      document.querySelector('#monitorToggles [data-scsp-slot="0"]').classList.contains('is-key-on') === keyed,
      {seconds,keyed});
  }
  await stop.click();
  await checkSeek();
  await checkWav();
  // Replace PCM at the same address after the first note in an original VGZ.
  const demo=Buffer.from(buildScspSongDemo());
  const firstWait=demo.indexOf(Buffer.from([0x61,0x11,0x2b]),256)+3;
  assert(firstWait>258);
  const replacement=Buffer.from(demo.subarray(256,256+7+demo.readUInt32LE(259)));
  replacement.fill(0,11);
  const rewritten=Buffer.concat([demo.subarray(0,firstWait),replacement,demo.subarray(firstWait)]);
  rewritten.writeUInt32LE(rewritten.length-4,4);
  await page.locator('#fileInput').setInputFiles({name:'rewrite.vgz',mimeType:'application/gzip',buffer:gzipSync(rewritten)});
  await play.click();await pause.click();
  await page.locator('#operatorInfoTab').click();
  const slotView=page.locator('#scspSlotPanel');
  await slotView.getByRole('checkbox').check();
  const preview=slotView.getByLabel('Slot 1 PCM preview');
  async function scspPreviewAt(seconds){
    await page.waitForFunction(()=>!document.querySelector('#playbackSeek').disabled);
    await movePosition(seconds);
    await page.waitForFunction(ticks=>!document.querySelector('#playbackSeek').disabled &&
      +document.querySelector('#playbackSeek').value===ticks,Math.round(seconds*44100));
    await preview.waitFor();
    return preview.evaluate(canvas=>canvas.toDataURL());
  }
  const originalPreview=await scspPreviewAt(.2);
  assert.notEqual(await scspPreviewAt(.4),originalPreview);
  assert.equal(await scspPreviewAt(.2),originalPreview);
  await stop.click();await page.locator('#playlistTab').click();
  console.log('SCSP SSF/miniSSF and VGM/VGZ slot previews, including same-address RAM replacement and backward seek, passed');
  {
    // Wave 1 uses a different start within the same embedded sine sample.
    const demo=await readFile(new URL('../test/fixtures/ymf278b-embedded.vgm',import.meta.url));
    const start=demo.readUInt32LE(0x34)+0x34+15;
    demo.copy(demo,start+12,start,start+12);
    demo[start+14]=8;
    demo[start+18]=8;
    const buffer=Buffer.concat([demo.subarray(0,-1),Buffer.from([0xd0,2,8,1,...Array(180).fill(0x62),0x66])]);
    buffer.writeUInt32LE(buffer.length-4,4);buffer.writeUInt32LE(22050+3*44100,0x18);
    await page.locator('#fileInput').setInputFiles({name:'opl4-waves.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    await page.locator('#chipMonitorTabs').getByRole('tab',{name:'YMF278B PCM'}).click();
    const panel=page.locator('.ymf278bpcm-monitor');
    const overview=panel.getByRole('checkbox',{name:'Show all waveforms'});
    assert.equal(await overview.isChecked(),false);
    await play.click();await pause.click();await overview.check();
    assert.equal(await panel.locator('tbody tr').count(),24);
    const row=panel.locator('tbody tr').first(),wave=row.getByLabel('YMF278B PCM CH1 sample waveform');
    async function waveAt(seconds,number){
      await movePosition(seconds);
      await row.locator('td').nth(1).getByText(String(number),{exact:true}).waitFor();
      await wave.waitFor();
      return wave.evaluate(canvas=>canvas.toDataURL());
    }
    const first=await waveAt(.2,0);
    assert.notEqual(await waveAt(1,1),first);
    assert.equal(await waveAt(.2,0),first);
    await stop.click();await page.locator('#playlistTab').click();
    console.log('OPL4 PCM wave number and waveform switch together on forward and backward seek');
  }
  const writes = [];
  const write = (word,value) => writes.push(0xc7,word >> 8,word & 255,value);
  for (let n=0;n<32;n++) write(n,n < 16 ? 63 : 0);
  for (const [word,value] of [[0x101,0xff],[0x102,0xa0],[0x103,6],[0x104,0xf0],[0x100,0x80]]) write(word,value);
  for (const [word,value] of [[0x111,0x88],[0x112,0xd6],[0x113,6],[0x114,0xf0],[0x110,0x80]]) write(word,value);
  write(0x146,0); // CH5 bank 0, enabled sweep with an upward shift of 2.
  write(0x145,0x40);
  write(0x147,0x3a);
  write(0x142,0x80);
  write(0x140,0x80);
  write(0x154,0xf0);
  write(0x151,0x11);
  write(0x150,0x80);
  write(0x155,0x50); // CH6 noise tap 5.
  // Short opening chord, followed by isolated CH1 for the mixer audition.
  writes.push(0x61,0x00,0x10);
  write(0x152,0x40);
  write(0x150,0x80);
  writes.push(0x61,0x00,0x30);
  write(0x110,0);
  write(0x150,0);
  writes.push(0x61,0xff,0xbf);
  write(0x140,0);
  for (let i=0;i<32;i++) write(0xa0+i,i%2 ? 64 : 0xc0);
  write(0x145,0x70);
  write(0x140,0x80);
  write(0x101,0); // The second half is silent while the transport keeps playing.
  writes.push(0x61,0xff,0xff,0x66);
  const vsu = Buffer.alloc(0xc8 + writes.length);
  vsu.write('Vgm '); vsu.writeUInt32LE(vsu.length-4,4); vsu.writeUInt32LE(0x171,8); vsu.writeUInt32LE(0xc8-0x34,0x34);
  vsu.writeUInt32LE(5000000,0xc4); vsu.set(writes,0xc8);
  // Port 1 CH4, algorithm 3 / feedback 5, OP1 AR 19. Hold for five seconds.
  const opnCommands = [0x53,0xb0,0x2b,0x53,0x50,19,
    0x50,0x85,0x50,0x12,0x50,0x91,0x50,0xc3,0x50,0x20,0x50,0xe7,0x50,0xf2,
    ...Array(120).fill(0x62),0x50,0x9f,0x50,0xe1,...Array(180).fill(0x62),0x66];
  const opn = Buffer.concat([vsu.subarray(0,0xc8),Buffer.from(opnCommands)]);
  opn.writeUInt32LE(300*735,0x18);
  opn.writeUInt32LE(opn.length-4,4);
  opn.writeUInt32LE(0,0xc4);
  opn.writeUInt32LE(7670454,0x2c);
  opn.writeUInt32LE(3579545,0x0c);

  await page.locator('#fileInput').setInputFiles('test/fixtures/dual-ym2612.vgm');
  const dockChannels = page.locator('#monitorToggles');
  const chip1 = dockChannels.getByRole('group',{name:'YM2612 1',exact:true});
  const chip2 = dockChannels.getByRole('group',{name:'YM2612 2',exact:true});
  const ch2 = chip2.getByRole('button',{name:'CH2',exact:true});
  await ch2.click();
  await channelSummary.click();
  assert(await ch2.isHidden());
  assert(await play.isVisible());
  await channelSummary.click();
  assert.equal(await ch2.getAttribute('aria-pressed'),'false');
  assert.equal(await chip1.getByRole('button',{name:'CH2',exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await dockChannels.getByText('PSG',{exact:true}).count(),0);
  await page.locator('#operatorInfoTab').click();
  await page.locator('#chipMonitorTabs').getByRole('tab',{name:'YM2612 2'}).click();
  const soundChipMute = page.getByRole('button',{name:'Mute CH2',exact:true});
  assert.equal(await soundChipMute.getAttribute('aria-pressed'),'true');
  await ch2.press('Space');
  assert.equal(await soundChipMute.getAttribute('aria-pressed'),'false');

  {
    // Two chips hold different OP pitches and DAC levels at the same position.
    const header = Buffer.alloc(256);
    header.write('Vgm ');
    header.writeUInt32LE(0x171,8);
    header.writeUInt32LE(0xcc,0x34);
    header.writeUInt32LE(0x40000000 + 7670454,0x2c);
    header.writeUInt32LE(300 * 735,0x18);
    const wait = Array(60).fill(0x62);
    const commands = [...wait];
    for (const [write,offset] of [[0x52,0],[0xa2,10]]) {
      for (const [reg,value] of [[0x28,offset ? 0xa2 : 0x12],[0x27,0x40],[0xad,0x10],[0xa9,31+offset],[0xae,0x18],[0xaa,42+offset],
        [0xac,0x20],[0xa8,53+offset],[0xa6,0x28],[0xa2,64+offset],[0x2a,64+offset*12],[0x2b,128]]) {
        commands.push(write,reg,value);
      }
    }
    commands.push(...wait,0x52,0x28,0x52,0x52,0x27,128,0x52,0xa9,80,...wait,0x52,0x28,0x02,0x52,0x27,0,0x52,0x2b,0,...wait,...wait,0x66);
    const buffer = Buffer.concat([header,Buffer.from(commands)]);
    buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'dual-special.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const tabs = page.locator('#chipMonitorTabs');
    const view = page.locator('#fm2612Voice');
    await tabs.getByRole('tab',{name:'YM2612 1'}).click();
    const all = view.getByRole('checkbox',{name:'Show all FM channels'});
    await all.check();
    const table = view.locator('.overview-card[aria-label="CH3"] table');
    const wave = view.locator('.overview-dac canvas');
    const lit = table.locator('.operator-key-on');
    await play.click();
    await lit.filter({hasText:'OP1'}).waitFor();
    await table.getByLabel('OP3 · Key off',{exact:true}).waitFor();
    assert.deepEqual(await lit.allTextContents(),['OP1']);
    await lit.filter({hasText:'OP3'}).waitFor();
    assert.deepEqual(await lit.allTextContents(),['OP1','OP3']);
    await pause.click();
    async function seek(seconds) {
      await movePosition(seconds);
      await page.waitForFunction(()=>!document.querySelector('#playbackSeek').disabled);
    }
    await seek(1.5);
    await wave.waitFor();
    const waveImage = () => wave.evaluate(c=>c.toDataURL());
    const first = await waveImage();
    const pitches = () => table.locator('tbody tr').evaluateAll(rows=>rows.map(row=>Array.from(row.cells).slice(-2).map(c=>Number(c.textContent))));
    await table.getByLabel('OP3 · Key off',{exact:true}).waitFor();
    assert.deepEqual(await lit.allTextContents(),['OP1']);
    assert.deepEqual(await pitches(),[[2,31],[3,42],[4,53],[5,64]]);
    await tabs.getByRole('tab',{name:'YM2612 2'}).click();
    await page.waitForFunction(prev=>document.querySelector('#fm2612Voice .overview-dac canvas').toDataURL()!==prev,first);
    await lit.filter({hasText:'OP4'}).waitFor();
    assert.deepEqual(await lit.allTextContents(),['OP2','OP4']);
    assert.deepEqual(await pitches(),[[2,41],[3,52],[4,63],[5,74]]);
    await tabs.getByRole('tab',{name:'YM2612 1'}).click();
    await seek(2.5);
    await table.locator('tbody tr').first().getByText('80',{exact:true}).waitFor();
    await seek(3.5);
    await wave.waitFor({state:'hidden'});
    await lit.first().waitFor({state:'hidden'});
    assert.equal(await lit.count(),0);
    assert(await table.getByText('F-NUM',{exact:true}).isHidden());
    await seek(1.5);
    await wave.waitFor();
    assert.equal(await waveImage(),first);
    await table.getByLabel('OP3 · Key off',{exact:true}).waitFor();
    assert.deepEqual(await lit.allTextContents(),['OP1']);
    assert.deepEqual(await pitches(),[[2,31],[3,42],[4,53],[5,64]]);
    await all.uncheck(); await stop.click();
  }

  await page.locator('#fileInput').setInputFiles('test/fixtures/dual-ym2608-ssg.vgm');
  const opnaTabs = page.locator('#chipMonitorTabs');
  const ssgRow = page.locator('#ssgChannels tbody tr').first();
  await page.locator('#operatorInfoTab').click();
  await opnaTabs.getByRole('tab',{name:'YM2608 2'}).click();
  await page.getByRole('tab',{name:'SSG',exact:true}).click();
  await play.click();
  await ssgRow.locator('td').first().filter({hasText:'142'}).waitFor();
  await pause.click();
  await movePosition(1.5);
  await ssgRow.locator('td').last().filter({hasText:'12'}).waitFor();
  const ssgA = dockChannels.getByRole('group',{name:'YM2608 2',exact:true}).getByRole('button',{name:'SSG A'});
  await ssgA.click();
  assert.equal(await ssgRow.getByRole('button').getAttribute('aria-pressed'),'false');
  await opnaTabs.getByRole('tab',{name:'YM2608 1'}).click();
  await page.getByRole('tab',{name:'SSG',exact:true}).click();
  assert.equal(await ssgRow.locator('td').first().textContent(),'284');
  assert.equal(await ssgRow.getByRole('button').getAttribute('aria-pressed'),'true');
  await movePosition(.5);
  await ssgRow.locator('td').last().filter({hasText:'12'}).waitFor();
  await opnaTabs.getByRole('tab',{name:'YM2608 2'}).click();
  assert.equal(await ssgRow.locator('td').last().textContent(),'0');
  await ssgRow.getByRole('button').click();
  assert.equal(await ssgA.getAttribute('aria-pressed'),'true');
  await stop.click();

  await page.locator('#fileInput').setInputFiles('test/fixtures/dual-ym2608-rhythm-delta.vgm');
  await page.locator('#operatorInfoTab').click();
  await opnaTabs.getByRole('tab',{name:'YM2608 2'}).click();
  await page.getByRole('tab',{name:'Rhythm',exact:true}).click();
  await play.click();
  const snare = page.locator('#rhythmChannels tbody tr').nth(1);
  await snare.getByText('Start',{exact:true}).waitFor();
  await pause.click();
  const dock2 = dockChannels.getByRole('group',{name:'YM2608 2',exact:true});
  await snare.getByRole('button').click();
  assert.equal(await dock2.getByRole('button',{name:'Snare',exact:true}).getAttribute('aria-pressed'),'false');
  await page.getByRole('tab',{name:'ADPCM-B',exact:true}).click();
  await movePosition(1.5);
  const deltaRow = page.locator('#adpcmBChannels tbody tr');
  await deltaRow.getByText('32767',{exact:true}).waitFor();
  await dock2.getByRole('button',{name:'ADPCM-B',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Mute ADPCM-B',exact:true}).getAttribute('aria-pressed'),'true');
  await opnaTabs.getByRole('tab',{name:'YM2608 1'}).click();
  await page.getByRole('tab',{name:'ADPCM-B',exact:true}).click();
  await deltaRow.getByText('65535',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Mute ADPCM-B',exact:true}).getAttribute('aria-pressed'),'false');
  await movePosition(.25);
  await deltaRow.getByText('—',{exact:true}).first().waitFor();
  await stop.click();

  for (const variant of ['YM2610','YM2610B']) {
    await page.locator('#fileInput').setInputFiles('test/fixtures/dual-'+variant.toLowerCase()+'-adpcm.vgm');
    const second = dockChannels.getByRole('group',{name:variant+' 2',exact:true});
    await second.waitFor();
    const fmLabels = variant === 'YM2610' ? ['CH2','CH3','CH5','CH6'] : ['CH1','CH2','CH3','CH4','CH5','CH6'];
    assert.deepEqual(await second.locator('[data-monitor-toggle-kind="dual-fm-channel"]').allTextContents(),fmLabels);
    await page.locator('#operatorInfoTab').click();
    await opnaTabs.getByRole('tab',{name:variant+' 2'}).click();
    await page.getByRole('tab',{name:'FM',exact:true}).click();
    assert.deepEqual(await page.locator('#fm2612Voice [data-fm-channels] button:visible').allTextContents(),fmLabels);
    await page.getByRole('tab',{name:'ADPCM-A',exact:true}).click();
    await play.click();
    const sampleA = page.locator('#adpcmAChannels tbody tr').first();
    await sampleA.getByText('0x000100',{exact:true}).waitFor();
    await pause.click();
    await sampleA.getByRole('button',{name:'CH1',exact:true}).click();
    assert.equal(await second.getByRole('button',{name:'ADPCM-A CH1'}).getAttribute('aria-pressed'),'false');
    await movePosition(1.5);
    await page.getByRole('tab',{name:'ADPCM-B',exact:true}).click();
    await deltaRow.getByText('0x000100',{exact:true}).waitFor();
    await second.getByRole('button',{name:'ADPCM-B',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Mute ADPCM-B',exact:true}).getAttribute('aria-pressed'),'true');
    await opnaTabs.getByRole('tab',{name:variant+' 1'}).click();
    await page.getByRole('tab',{name:'ADPCM-B',exact:true}).click();
    await deltaRow.getByText('0x000000',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Mute ADPCM-B',exact:true}).getAttribute('aria-pressed'),'false');
    await movePosition(.25);
    await deltaRow.getByText('—',{exact:true}).first().waitFor();
    await page.getByRole('tab',{name:'ADPCM-A',exact:true}).click();
    await sampleA.getByText('0x000000',{exact:true}).waitFor();
    assert.equal(await sampleA.getByRole('button',{name:'CH1',exact:true}).getAttribute('aria-pressed'),'true');
    await stop.click();
  }

  {
    await page.locator('#fileInput').setInputFiles('test/fixtures/dual-psg.vgm');
    const second = dockChannels.getByRole('group',{name:'Sega PSG 2',exact:true});
    await second.waitFor();
    await page.locator('#operatorInfoTab').click();
    const select = n => page.locator('#chipMonitorTabs').getByRole('tab',{name:'Sega PSG '+n}).click();
    await select(2);
    await play.click();
    const tone = page.locator('#segaPsgChannels tbody tr').first();
    await tone.getByText('165',{exact:true}).waitFor();
    await pause.click();
    await second.getByRole('button',{name:'CH1',exact:true}).click();
    assert.equal(await tone.getByRole('button').getAttribute('aria-pressed'),'false');
    await select(1);
    await tone.getByText('259',{exact:true}).waitFor();
    assert.equal(await tone.getByRole('button').getAttribute('aria-pressed'),'true');
    await movePosition(1.5);
    await select(2);
    await tone.getByText('4',{exact:true}).waitFor();
    await tone.getByRole('button').click();
    assert.equal(await second.getByRole('button',{name:'CH1',exact:true}).getAttribute('aria-pressed'),'true');
    await stop.click();
  }
  async function openOpnMonitor() {
    await page.locator('#fileInput').setInputFiles({name:'monitor.vgm',mimeType:'application/octet-stream',buffer:opn});
    await page.locator('#operatorInfoTab').click();
    const soundChip = page.getByRole('tabpanel',{name:'SoundChip',exact:true});
    const chips = soundChip.getByRole('tab');
    assert.equal(await page.locator('#playlistPanel .channel-toggle').count(),0);
    assert(await page.locator('#dockPlayPane').getByRole('button',{name:'PSG',exact:true}).count());
    assert.deepEqual(await chips.allTextContents(),['YM2612','Sega PSG']);
    await chips.first().click();
    assert(await soundChip.getByText('FM Channel Monitor',{exact:true}).isVisible());
    await page.keyboard.press('ArrowRight');
    assert.equal(await chips.last().getAttribute('aria-selected'),'true');
    assert(await page.locator('#psgMonitorTitle').isVisible());
    assert(await page.locator('#fm2612Voice').isHidden());
  }
  await openOpnMonitor();
  const psgRows = page.locator('#segaPsgChannels tbody tr');
  await play.click();
  await psgRows.first().locator('td').first().filter({hasText:'293'}).waitFor();
  await pause.click();
  const checkPsg = async (late) => {
    assert.equal(await psgRows.count(),4);
    assert.equal(await psgRows.first().evaluate(row=>row.classList.contains('is-active')),!late);
    assert.deepEqual(await psgRows.first().locator('td').allTextContents(),['293','Tone',late?'15 · MUTE':'1']);
    assert.deepEqual(await psgRows.last().locator('td').allTextContents(),[late?'32':'Tone 3 · period 515',late?'Periodic':'White','2']);
  };
  await checkPsg(false);
  async function checkMonitorMute(rowButton, dockLabel) {
    const dock = page.locator('#dockPlayPane').getByRole('button',{name:dockLabel,exact:true});
    await rowButton.click();
    assert.equal(await dock.getAttribute('aria-pressed'),'false');
    await dock.click();
    await page.waitForFunction(button=>button.ariaPressed==='true',await rowButton.elementHandle());
  }
  await checkMonitorMute(psgRows.last().getByRole('button'), 'PSG CH4 Noise');
  await movePosition(3);
  await psgRows.last().getByText('Periodic',{exact:true}).waitFor();
  await checkPsg(true);
  await movePosition(1);
  await psgRows.last().getByText('White',{exact:true}).waitFor();
  await checkPsg(false);
  console.log('PSG tone, noise, attenuation and paused forward/backward seek passed');
  await page.locator('#chipMonitorTab0').click();
  const voiceView = page.locator('#fm2612Voice');
  await voiceView.getByRole('button',{name:'CH4',exact:true}).click();
  await play.click();
  await page.waitForFunction(() => !document.querySelector('#pauseButton').disabled && document.querySelector('[data-fm-feedback]').textContent === 'Feedback 5');
  await pause.click();
  assert.match(await voiceView.locator('[data-fm-routing]').innerText(),/ALGO 3/);
  assert.equal(await voiceView.locator('.fm-operator-values tbody tr').first().locator('td').nth(4).innerText(),'19');
  const allFm = voiceView.getByRole('checkbox',{name:'Show all FM channels'});
  assert.equal(await allFm.isChecked(),false);
  await allFm.check();
  const cards = voiceView.locator('.overview-card');
  assert.equal(await cards.count(),6);
  assert.equal(await cards.nth(3).locator('tbody tr').first().locator('td').nth(5).innerText(),'19');
  assert.equal(await cards.locator('canvas:visible').count(),6);
  await allFm.uncheck();
  await voiceView.getByRole('button',{name:'CH1',exact:true}).click();
  await voiceView.getByRole('button',{name:'CH4',exact:true}).click();
  await voiceView.getByRole('button',{name:'Open in Instrument'}).click();
  const instrument = page.locator('#tfiInfoPanel');
  assert(await instrument.isVisible());
  assert.equal(await instrument.locator('.tfi-title').innerText(),'monitor_ch4.tfi');
  const [snapshot] = await Promise.all([
    page.waitForEvent('download'), instrument.getByRole('button',{name:'Download TFI'}).click(),
  ]);
  const patch = await readFile(await snapshot.path());
  assert.equal(patch.length,42);
  assert.deepEqual([patch[0],patch[1],patch[6]],[3,5,19]); // ALG, FB, OP1 AR
  {
    // A standalone YM2612 also restores its registers when the paused cursor moves.
    const header = Buffer.from(opn.subarray(0,0xc8));
    header.writeUInt32LE(0,0x0c);
    const commands = [0x53,0x50,19,...Array(120).fill(0x62),0x53,0x50,29,...Array(180).fill(0x62),0x66];
    const buffer = Buffer.concat([header,Buffer.from(commands)]);
    buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'fm-only.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    await allFm.check();
    await play.click(); await pause.click();
    const attack = cards.nth(3).locator('tbody tr').first().locator('td').nth(5);
    for (const [position, value] of [[0.5,19],[3,29],[0.5,19]]) {
      await movePosition(position);
      await attack.filter({hasText:new RegExp('^'+value+'$')}).waitFor();
      await page.waitForFunction(()=>!document.querySelector('#playbackSeek').disabled);
    }
    await allFm.uncheck(); await stop.click();
  }
  {
    // A sustained PSG tone keeps the VGM output measurable while FM is auditioned.
    const header=Buffer.alloc(256);
    header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
    header.writeUInt32LE(7670454,0x2c);header.writeUInt32LE(3579545,0x0c);
    header.writeUInt32LE(20*44100,0x18);
    const buffer=Buffer.concat([header,Buffer.from([0x52,0xb0,7,0x50,0x85,0x50,0x12,0x50,0x91,...Array(1200).fill(0x62),0x66])]);
    buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'audition.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#status').filter({hasText:'Parsed audition.vgm'}).waitFor({state:'attached'});
    await page.locator('#operatorInfoTab').click();
    await play.click();await checkOutput(true);
    await page.evaluate(()=>{window.vgmMeter=window.testMeter;window.metersBeforeAudition=window.testMeters.length;});
    await page.locator('#tfiInfoTab').click();
    const tone=Buffer.from([7,0,...Array(4).fill([1,3,32,0,31,0,0,15,0,0]).flat()]);
    await instrument.locator('input[type=file]').setInputFiles({name:'audition.tfi',mimeType:'application/octet-stream',buffer:tone});
    await instrument.locator('select[aria-label="TFI instrument"]').selectOption({label:'audition.tfi'});
    const key=await instrument.locator('.tfi-info-keyboard [data-key]').first().getAttribute('data-key');
    await page.keyboard.down(key);
    try{
      await page.waitForFunction(()=>{
        const audible=meter=>{
          const pcm=new Float32Array(meter.fftSize);
          meter.getFloatTimeDomainData(pcm);
          return meter.context.state==='running' && Math.max(...pcm)-Math.min(...pcm)>.001;
        };
        return audible(window.vgmMeter) && window.testMeters.slice(window.metersBeforeAudition).some(m=>m.context!==window.vgmMeter.context && audible(m));
      },null,{timeout:10000});
      const position=Number(await page.locator('#playbackSeek').inputValue());
      await page.waitForFunction(start=>Number(document.querySelector('#playbackSeek').value)>start+4410,position);
    }finally{await page.keyboard.up(key);}
    await page.locator('#operatorInfoTab').click();
    await page.waitForFunction(()=>window.testMeter.context.state==='suspended' && window.vgmMeter.context.state==='running');
    await stop.click();
    console.log('First TFI keyboard audition sounds independently while VGM playback continues');
  }
  await page.locator('#operatorInfoTab').click();
  for (const [chip,offset,command,clock,expected] of [
    ['YM2203',0x44,0x55,4000000,[1,2,3]], ['YM2608',0x48,0x56,8000000,[1,2,3,4,5,6]],
    ['YM2610',0x4c,0x58,8000000,[2,3,5,6]], ['YM2610B',0x4c,0x58,0x80000000+8000000,[1,2,3,4,5,6]],
  ]) {
    const header = Buffer.from(opn.subarray(0,0xc8));
    header.writeUInt32LE(0,0x0c); header.writeUInt32LE(0,0x2c); header.writeUInt32LE(clock,offset);
    const opna = chip === 'YM2608';
    const percussion = opna ? 'Rhythm' : 'ADPCM-A';
    const deltaRom = opna || chip.startsWith('YM2610') ?
      [0x67,0x66,opna ? 0x81 : 0x83,8,16,0,0,0,16,0,0,0,0,0,0,...Array(4096).fill(0x17)] : [];
    const commands = [...deltaRom,command,0x27,0x40,command,0xac,0x23,command,0xa8,0x55,command,0x28,0x52,
      command,0,0x23,command,1,1,command,7,0x3e,command,8,9,
      ...(opna ? [0x56,0x11,47,0x56,0x18,0x91,0x56,0x10,3,
        0x57,1,0x40,0x57,2,4,0x57,4,9,0x57,9,0x34,0x57,10,0x12,0x57,11,200,0x57,0,0xb0] : []),
      ...(chip.startsWith('YM2610') ? [0x67,0x66,0x82,8,8,0,0,0,8,0,0,0,0,0,0,...Array(2048).fill(0x17).fill(0x80,768,1024),0x59,1,47,0x59,8,0x91,0x59,0x10,2,0x59,0x20,5,0x59,0,3,
        0x58,0x11,0x40,0x58,0x12,4,0x58,0x14,9,0x58,0x19,0x34,0x58,0x1a,0x12,0x58,0x1b,200,0x58,0x10,0x90] : []),
      ...Array(60).fill(0x62),...(opna ? [0x56,0x2e,0,0x67,0x66,0x81,32,0,0,0,0,16,0,0,16,0,0,0,...Array(24).fill(0x83)] : chip.startsWith('YM2610') ? [0x58,0x1a,0x18] : []),...Array(30).fill(0x62),command,0x42,56,command,6,11,command,7,0x36,
      command,11,0x34,command,12,2,command,13,14,command,8,16,
      ...(opna ? [0x56,0x2d,0,0x56,0x10,0x81,0x57,10,0x24,0x57,0,0xb0,0x57,1,0x41,0x57,0,1] : []),
      ...(chip.startsWith('YM2610') ? [0x59,0x10,3,0x59,0,1,0x59,0x10,2,0x59,0,0x81,0x58,0x1a,0x24,0x58,0x10,0x90,0x58,0x10,1] : []),...Array(210).fill(0x62),0x66];
    const buffer = Buffer.concat([header,Buffer.from(commands)]);
    buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:chip+'.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    await page.locator('#chipMonitorTabs').getByRole('tab',{name:chip,exact:true}).click();
    const channelButtons=voiceView.locator('[data-fm-channels] button:visible');
    assert.deepEqual(await channelButtons.allTextContents(),expected.map(n=>'CH'+n));
    const first=await channelButtons.first().boundingBox(), second=await channelButtons.nth(1).boundingBox();
    assert.equal(first.x,second.x);assert(first.y<second.y);
    const ch3=voiceView.getByRole('button',{name:'CH3',exact:true});
    await ch3.click();await play.click();
    await voiceView.locator('[data-fm-status]').getByText('CH3 mode 3-slot').waitFor();
    assert(await ch3.evaluate(el=>el.classList.contains('is-key-on')));
    const rows=voiceView.locator('.fm-operator-values tbody tr');
    assert.equal(await rows.nth(2).locator('td').last().innerText(),'853');
    const tl=rows.first().locator('td').nth(2);
    await page.waitForFunction(el=>el.textContent==='56' && el.getAnimations().length>0,await tl.elementHandle());
    const sections = page.getByRole('tablist',{name:chip+' sections',exact:true});
    assert.deepEqual(await sections.getByRole('tab').allTextContents(), chip === 'YM2203' ? ['FM','SSG'] : ['FM','SSG',percussion,'ADPCM-B']);
    assert.equal(await sections.getByRole('tab',{name:'FM',exact:true}).getAttribute('aria-selected'),'true');
    await sections.getByRole('tab',{name:'SSG',exact:true}).click();
    assert(await voiceView.isHidden());
    await pause.click();
    assert.equal(await rows.first().getByText('On',{exact:true}).count(),1);
    const ssgRows = page.locator('#ssgChannels tbody tr');
    assert.deepEqual(await ssgRows.locator('th').allTextContents(), ['CH A','CH B','CH C']);
    const channelA = ssgRows.first();
    await channelA.getByText('ENV',{exact:true}).waitFor();
    await checkMonitorMute(channelA.getByRole('button'), 'SSG A');
    assert.deepEqual(await channelA.locator('td').allTextContents(), ['291','ON','ON','ENV']);
    const shared = page.locator('#ssgShared');
    for (const text of ['NOISE PERIOD 11','ENV PERIOD 564','SHAPE 14']) {
      assert(await shared.getByText(text,{exact:true}).isVisible());
    }
    await movePosition(.5);
    await channelA.getByText('9',{exact:true}).waitFor();
    assert.deepEqual(await channelA.locator('td').allTextContents(), ['291','ON','OFF','9']);
    assert(await shared.getByText('SHAPE 0',{exact:true}).isVisible());
    await movePosition(3);
    await channelA.getByText('ENV',{exact:true}).waitFor();
    assert(await shared.getByText('SHAPE 14',{exact:true}).isVisible());
    if (opna || chip.startsWith('YM2610')) {
      const a = page.locator(opna ? '#rhythmChannels tbody tr' : '#adpcmAChannels tbody tr'), b = page.locator('#adpcmBChannels tbody tr');
      await sections.getByRole('tab',{name:percussion}).click();
      await a.first().getByText('Stop',{exact:true}).waitFor();
      assert.equal(await a.count(),6);
      await checkMonitorMute(a.nth(1).locator('th button'), opna ? 'Snare' : 'ADPCM-A CH2');
      if (opna) assert.deepEqual(await a.locator('th').allTextContents(),['Bass drum','Snare','Cymbal','Hi-hat','Tom','Rim shot']);
      assert.deepEqual(await a.first().locator('td').allTextContents(),opna ? ['Stop','17','L'] : ['Stop','0x000200','0x0005FF','17','L','Open sample']);
      assert.equal(await a.nth(1).locator('td').first().innerText(),'Start');
      assert.equal(await page.locator(opna ? '#rhythmTotalLevel' : '#adpcmTotalLevel').innerText(),'47');
      if (!opna) {
        const toggle=page.locator('#adpcmAMonitor').getByRole('checkbox',{name:'Show all waveforms'});
        assert.equal(await toggle.isChecked(),false);
        await toggle.check();
        const plot=a.first().getByLabel('ADPCM-A CH1 last hit waveform');
        await plot.waitFor();
        assert.equal(await a.locator('canvas:visible').count(),2);
        const after=await plot.evaluate(canvas=>canvas.toDataURL());
        await movePosition(.5);
        await page.waitForFunction(after=>document.querySelector('#adpcmAChannels canvas').toDataURL()!==after,after);
        await movePosition(3);
        await page.waitForFunction(after=>document.querySelector('#adpcmAChannels canvas').toDataURL()===after,after);
        await a.first().getByText('Stop',{exact:true}).waitFor();
      }
      async function checkSampleJump(range, time, source = a) {
        const open = source.first().getByRole('button',{name:'Open sample'});
        if (source === a) assert(await a.last().getByRole('button',{name:'Open sample'}).isDisabled());
        await open.click();
        const row = page.locator('#sampleExplorerPanel details[open]').filter({has:page.locator('summary',{hasText:range})});
        await row.locator('summary').waitFor();
        assert(await row.locator('summary').evaluate(el=>el===document.activeElement));
        assert.match(await row.locator('option:checked').innerText(),time);
        await page.waitForFunction(canvas => canvas.dataset.occurrence === canvas.closest('details').querySelector('select').value &&
          canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data.some(Boolean), await row.locator('canvas').elementHandle());
        await page.evaluate(()=>{window.testPeak=0;});
        await row.getByRole('button',{name:'Preview centered (up to 10 s)'}).click();
        await page.waitForFunction(()=>window.testPeak>0);
        const duration = await page.evaluate(()=>window.testPreviewDuration);
        await page.locator('#operatorInfoTab').click();
        return duration;
      }
      if (!opna) await checkSampleJump('0x300–0x5ff',/1.500 s/);
      await sections.getByRole('tab',{name:'ADPCM-B'}).click();
      await b.getByText('Reset',{exact:true}).waitFor();
      if (opna) assert.deepEqual((await b.locator('td').allTextContents()).slice(1,3),['0x000080','0x00013F']);
      const range = opna ? '0x10–0x27' : '0x400–0x9ff';
      const highDuration = await checkSampleJump(range,/1.500 s/,b);
      await movePosition(.5);
      await b.getByText('Start',{exact:true}).waitFor();
      assert.deepEqual(await b.locator('td').allTextContents(),['Start',opna?'0x000010':'0x000400',opna?'0x000027':'0x0009FF','200','R','4660','On','Open sample']);
      const deltaWave=page.locator('#adpcmBMonitor [data-delta-wave]');
      {
        assert.equal(await deltaWave.evaluate(el=>el.open),false);
        await deltaWave.locator('summary').click();
        const graph=deltaWave.locator('canvas');
        const rateLabel=(value,prescale=6)=>'Delta-N '+value+' · '+(8000000/(24*prescale)*value/65536).toFixed(1)+' Hz';
        await deltaWave.locator('output').filter({hasText:rateLabel(0x1234)}).waitFor();
        await graph.waitFor();
        const initialWave=await graph.evaluate(el=>el.toDataURL());
        await movePosition(1.2);
        await deltaWave.locator('output').filter({hasText:opna ? rateLabel(0x1234,3) : rateLabel(0x1834)}).waitFor();
        assert.equal(await graph.evaluate(el=>el.toDataURL()),initialWave);
        if(opna){
          await movePosition(3);
          await deltaWave.locator('output').filter({hasText:rateLabel(0x2434)}).waitFor();
          assert.notEqual(await graph.evaluate(el=>el.toDataURL()),initialWave);
        }
        await movePosition(.5);
        await deltaWave.locator('output').filter({hasText:rateLabel(0x1234)}).waitFor();
        assert.equal(await graph.evaluate(el=>el.toDataURL()),initialWave);
      }
      const lowDuration = await checkSampleJump(range,/0.000 s/,b);
      assert(lowDuration > highDuration,chip+' lower Delta-N must play the same sample more slowly');
      await sections.getByRole('tab',{name:percussion}).click();
      await a.first().getByText('Start',{exact:true}).waitFor();
      if (!opna) await checkSampleJump('0x200–0x5ff',/0.000 s/);
      await sections.getByRole('tab',{name:percussion}).press('Home');

      assert(await ch3.isVisible());
      assert.equal(await ch3.getAttribute('aria-pressed'),'true');
      assert(await page.locator('#ssgChannels').isHidden());
    }
    console.log(chip+' SSG live settings and paused backward/forward seek passed');
    console.log(chip+' channel list, CH3 slots, key mask and live parameter highlight passed');
  }
  {
    const header=Buffer.from(opn.subarray(0,0xc8));
    header.writeUInt32LE(0,0x0c);header.writeUInt32LE(0,0x2c);header.writeUInt32LE(8000000,0x48);
    const rhythmCommands=[0x56,0x11,63,0x56,0x19,0xdf];
    for(let beat=0;beat<120;beat++)rhythmCommands.push(0x56,0x10,2,...Array(6).fill(0x62));
    const buffer=Buffer.concat([header,Buffer.from([...rhythmCommands,0x66])]);
    buffer.writeUInt32LE(buffer.length-4,4);buffer.writeUInt32LE(120*6*735,0x18);
    const files=page.locator('#fileInput');
    await files.setInputFiles({name:'rhythm-test.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    await page.getByRole('tab',{name:'Rhythm',exact:true}).click();
    const panel=page.locator('#rhythmMonitor'),toggle=panel.getByRole('checkbox',{name:'Show all waveforms'});
    assert.equal(await toggle.isChecked(),false);
    await toggle.check();
    await panel.getByText('Import an 8 KiB YM2608 rhythm ROM to view waveforms.').waitFor();
    const rom=await readFile(new URL('../docs/js/tetorica_ym2608_adpcm_rom.bin',import.meta.url));
    await files.setInputFiles({name:'tetorica-rhythm.bin',mimeType:'application/octet-stream',buffer:rom});
    await panel.getByText('tetorica-rhythm.bin',{exact:true}).waitFor();
    const plots=panel.locator('canvas:visible');
    const images=()=>plots.evaluateAll(nodes=>nodes.map(canvas=>canvas.toDataURL()));
    const original=await images();
    assert.equal(new Set(original).size,6);
    const buttons=panel.locator('tbody th button');
    for(const i of [0,2,3,4,5])await buttons.nth(i).click();
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('#rhythmChannels th button'),
      button=>button.ariaPressed).join(',')==='false,true,false,false,false,false');
    // Sample Explorer previews can create their own output after the persistent
    // VGM output was attached. Read all running outputs for this solo check.
    const hearRhythm=audible=>page.waitForFunction(expected=>{
      const pcm=new Float32Array(2048);
      const sounding=window.testMeters.some(meter=>{
        if(meter.context.state!=='running')return false;
        meter.getFloatTimeDomainData(pcm);
        return Math.max(...pcm)-Math.min(...pcm)>.0001;
      });
      return sounding===expected;
    },audible,{timeout:5000,polling:10});
    await play.click();
    await panel.locator('tr.is-active').getByRole('button',{name:'Snare',exact:true}).waitFor();
    await hearRhythm(true);
    await buttons.nth(1).click();
    await hearRhythm(false);
    assert.deepEqual(await images(),original);
    await stop.click();
    const modified=Buffer.from(rom);
    modified.fill(0x80,0x1c0,0x440);
    await files.setInputFiles({name:'snare-replaced.bin',mimeType:'application/octet-stream',buffer:modified});
    await panel.getByText('snare-replaced.bin',{exact:true}).waitFor();
    const changed=await images();
    assert.deepEqual(changed.map((value,i)=>value!==original[i]),[false,true,false,false,false,false]);
    await toggle.uncheck();
    await panel.locator('canvas').first().waitFor({state:'hidden'});
    console.log('OPNA six rhythm waves, snare solo, key flash and same-track ROM replacement passed');
  }
  {
    const header = Buffer.alloc(256);
    header.write('Vgm '); header.writeUInt32LE(0x171,8); header.writeUInt32LE(0xcc,0x34);
    header.writeUInt32LE(8192000,0x90); header[0x94] = 12;
    const hit = value => [0xb7,0,2,...Array.from({length:80},()=>[0xb7,1,value,0x61,12,0]).flat(),0xb7,0,1];
    const commands = [...hit(0x77),...Array(120).fill(0x62),...hit(0xff),...Array(180).fill(0x62),0x66];
    const buffer = Buffer.concat([header,Buffer.from(commands)]);
    buffer.writeUInt32LE(buffer.length-4,4); buffer.writeUInt32LE(300*735+1920,0x18);
    await page.locator('#fileInput').setInputFiles({name:'oki-two-hits.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const panel = page.locator('.oki6258-monitor'), toggle = panel.getByRole('checkbox');
    const wave = panel.locator('canvas');
    assert.equal(await toggle.isChecked(),false);
    await toggle.check();
    await play.click();
    await wave.waitFor();
    await pause.click();
    await movePosition(0.5);
    await panel.getByText(/ADPCM at 0.000 s/).waitFor();
    const first = await wave.evaluate(c => c.toDataURL());
    await movePosition(3);
    await panel.getByText(/ADPCM at 2.022 s/).waitFor();
    assert.notEqual(await wave.evaluate(c => c.toDataURL()),first);
    await movePosition(0.5);
    await panel.getByText(/ADPCM at 0.000 s/).waitFor();
    assert.equal(await wave.evaluate(c => c.toDataURL()),first);
    await toggle.uncheck(); assert(await wave.isHidden());
    await stop.click();
    console.log('OKIM6258 last-hit waveform follows playback and paused forward/backward seeks');
  }
  {
    const header = Buffer.alloc(256);
    header.write('Vgm '); header.writeUInt32LE(0x171,8); header.writeUInt32LE(0xcc,0x34);
    header.writeUInt32LE(3579545,0x58); header.writeUInt32LE(5*44100,0x18);
    const block = value => [0x67,0x66,0x88,40,0,0,0,32,0,0,0,0,0,0,0,...Array(32).fill(value)];
    const playHit = [0x5c,7,0xb0];
    const commands = [...block(0x17),0x5c,8,1,0x5c,17,0x80,0x5c,18,255,...playHit,
      ...Array(60).fill(0x62),...block(0x89),...Array(60).fill(0x62),...playHit,...Array(180).fill(0x62),0x66];
    const buffer = Buffer.concat([header,Buffer.from(commands)]);
    buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'y8950-replaced.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    await page.locator('#chipMonitorTabs').getByRole('tab',{name:'Y8950 ADPCM'}).click();
    const panel = page.locator('.y8950-adpcm-monitor'), wave = panel.locator('canvas');
    assert(await wave.isHidden());
    await panel.locator('summary').click();
    await play.click(); await wave.waitFor(); await pause.click();
    const first = await wave.evaluate(c => c.toDataURL());
    await movePosition(3);
    await page.waitForFunction(image => document.querySelector('.y8950-adpcm-monitor canvas').toDataURL()!==image,first);
    await movePosition(1.5);
    await page.waitForFunction(image => document.querySelector('.y8950-adpcm-monitor canvas').toDataURL()===image,first);
    await stop.click();
    console.log('Y8950 external waveform follows start-time memory through replacement and paused seeks');
  }
  {
    const header = Buffer.alloc(256);
    header.write('Vgm '); header.writeUInt32LE(0x171,8); header.writeUInt32LE(0xcc,0x34);
    header.writeUInt32LE(23011361,0x70); header.writeUInt32LE(6*44100,0x18);
    const write = (reg,value) => [0xb2,reg*16+(value>>8),value&255];
    const wait = Array(120).fill(0x62);
    const commands = [...write(0,5),...write(1,1000),...write(2,750),...wait,
      ...write(2,500),...write(3,750),...wait,...write(4,250),...wait,0x66];
    const buffer = Buffer.concat([header,Buffer.from(commands)]);
    buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'pwm-stereo.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    await page.locator('#chipMonitorTabs').getByRole('tab',{name:'32X PWM'}).click();
    const panel = page.locator('.pwm-monitor');
    assert.equal(await panel.locator('details').evaluate(d=>d.open),false);
    await panel.locator('summary').click();
    await play.click(); await pause.click();
    async function checkWave(seconds,expectedRows) {
      await movePosition(seconds);
      await page.waitForFunction(rows=>[...document.querySelectorAll('.pwm-monitor canvas')].every((c,i)=>{
        if (c.hidden) return false;
        const pixel=c.getContext('2d').getImageData(192,rows[i],1,1).data;
        return pixel[0]===165 && pixel[1]===223;
      }),expectedRows);
    }
    await checkWave(1,[12,24]);
    await checkWave(3,[24,12]);
    await checkWave(5,[35,35]);
    await checkWave(1,[12,24]);
    await stop.click();
    console.log('32X PWM left, right and mono waveform windows follow paused forward/backward seeks');
  }
  {
    const header = Buffer.alloc(256);
    header.write('Vgm '); header.writeUInt32LE(0x171,8); header.writeUInt32LE(0xcc,0x34);
    header.writeUInt32LE(7670454,0x2c); header.writeUInt32LE(6*44100,0x18);
    const wait = Array(60).fill(0x62);
    const commands = [...wait,0x52,0x2b,128,0x52,0x2a,192,...wait,0x52,0x2a,64,...wait,
      0x52,0x2b,0,...wait,...wait,...wait,0x66];
    const buffer = Buffer.concat([header,Buffer.from(commands)]);
    buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'ch6-dac.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const voice = page.locator('#fm2612Voice'), dac = voice.locator('[data-dac-monitor]');
    await voice.getByRole('button',{name:'CH6',exact:true}).click();
    assert.equal(await dac.locator('details').evaluate(d=>d.open),false);
    await dac.locator('summary').click();
    await play.click(); await pause.click();
    async function checkDac(seconds,mode,row) {
      await movePosition(seconds);
      await page.waitForFunction(({mode,row})=>{
        const panel=document.querySelector('#fm2612Voice [data-dac-monitor]');
        const pixel=panel.querySelector('canvas').getContext('2d').getImageData(192,row,1,1).data;
        return panel.querySelector('output').textContent.includes('CH6 · '+mode+' ·') && pixel[0]===165;
      },{mode,row});
    }
    await checkDac(.5,'FM',32); await checkDac(1.5,'DAC',16); await checkDac(2.5,'DAC',47);
    await checkDac(4,'FM',32); await checkDac(1.5,'DAC',16);
    await stop.click();
    console.log('YM2612 CH6 mode and DAC waveform follow both hits and paused seeks');
  }
  {
    const header = Buffer.alloc(256);
    header.write('Vgm '); header.writeUInt32LE(0x171,8); header.writeUInt32LE(0xcc,0x34);
    header.writeUInt32LE(1789773,0x84); header.writeUInt32LE(6*44100,0x18);
    const write = (r,v) => [0xb4,r,v], wait = Array(120).fill(0x62);
    const commands = [0x67,0x66,0xc2,3,0,0,0,0,0xc0,0x0f,...write(16,0x40),...write(17,63),
      ...write(18,0),...write(19,0),...write(21,16),...wait,...write(21,0),...write(17,19),
      ...wait,...write(17,100),...wait,0x66];
    const buffer = Buffer.concat([header,Buffer.from(commands)]);
    buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'dmc-dac.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const panel = page.locator('#nesVoiceMonitor');
    await panel.getByRole('button',{name:'DMC',exact:true}).click();
    assert.equal(await panel.locator('details').evaluate(d=>d.open),false);
    await panel.locator('summary').click();
    await play.click(); await pause.click();
    async function checkDirect(seconds,n) {
      await movePosition(seconds);
      await panel.getByText('DAC level '+n+' / 127',{exact:true}).waitFor();
    }
    await checkDirect(3,19);
    const plot=panel.getByLabel('NES DMC DAC waveform'), low=await plot.evaluate(c=>c.toDataURL());
    await checkDirect(5,100);
    assert.notEqual(await plot.evaluate(c=>c.toDataURL()),low);
    await movePosition(1);
    await page.waitForFunction(()=>/DAC level (6[0-9]|7[01]) /.test(document.querySelector('#nesVoiceMonitor details output').textContent));
    const sample=await plot.evaluate(c=>c.toDataURL());
    await checkDirect(3,19);
    await movePosition(1);
    await page.waitForFunction(image=>document.querySelector('#nesVoiceMonitor details canvas').toDataURL()===image,sample);
    await stop.click();
    console.log('NES DMC sample and direct DAC levels follow paused seeks');
  }
  {
    const header = Buffer.alloc(256);
    header.write('Vgm '); header.writeUInt32LE(0x171,8); header.writeUInt32LE(0xcc,0x34);
    header.writeUInt32LE(3579545,0xa4); header.writeUInt32LE(6*44100,0x18);
    const w=(r,v)=>[0xb9,r,v], wait=Array(60).fill(0x62);
    const voice=ch=>[...w(0,ch),...Array.from({length:32},(_,i)=>w(6,(i+ch)%32)).flat(),
      ...w(2,254),...w(5,255),...w(4,0x9f)];
    const commands=[...w(1,255),...voice(1),...voice(0),...wait,...w(4,0xdf),...w(6,24),...wait,
      ...w(6,8),...wait,...w(4,0x9f),...wait,...wait,...wait,0x66];
    const buffer=Buffer.concat([header,Buffer.from(commands)]);
    buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'huc-wave-dda.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const panel=page.locator('.huc6280-monitor'), toggle=panel.getByRole('checkbox');
    assert.equal(await toggle.isChecked(),false);
    await toggle.check();
    await play.click(); await pause.click();
    async function checkDda(seconds,mode,y) {
      await movePosition(seconds);
      await page.waitForFunction(({mode,y})=>{
        const rows=document.querySelectorAll('.huc6280-monitor tbody tr');
        const pixel=(i,row)=>rows[i].querySelector('canvas').getContext('2d').getImageData(96,row,1,1).data[0];
        return rows[0].cells[1].textContent===mode && rows[1].cells[1].textContent==='Wave'
          && pixel(0,y)===165 && pixel(1,20)===165;
      },{mode,y});
    }
    await checkDda(.5,'Wave',20); await checkDda(1.5,'PCM/DDA',10);
    await checkDda(2.5,'PCM/DDA',29); await checkDda(4,'Wave',20); await checkDda(1.5,'PCM/DDA',10);
    await toggle.uncheck(); assert(await panel.locator('canvas').first().isHidden());
    await stop.click();
    await page.locator('#noteishTab').click();await page.locator('#notePitchTab').click();
    const cards=page.locator('#noteishGrid .noteish-card');
    await play.click();
    await cards.nth(0).locator('.noteish-state').filter({hasText:'PCM/DDA'}).waitFor();
    assert.equal(await cards.nth(0).locator('.noteish-cents').textContent(),'no base note');
    assert.equal(await cards.nth(1).locator('.noteish-state').textContent(),'Wave');
    await cards.nth(0).locator('.noteish-state').filter({hasText:'Wave'}).waitFor();
    assert.match(await cards.nth(0).locator('.noteish-cents').textContent(),/cents/);
    await stop.click();
    console.log('HuC6280 live Note-ish follows Wave/DDA/Wave and SoundChip restores both channels on seek');
  }
  {
    const header=Buffer.alloc(256);
    header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
    header.writeUInt32LE(3072000,0xc0);header.writeUInt32LE(6*44100,0x18);
    const w=(r,v)=>[0xbc,r,v],wait=Array(60).fill(0x62);
    const ram=Array.from({length:32},(_,i)=>[0xc6,0,i,(i*11)&255]).flat();
    const commands=[...ram,...w(0,192),...w(1,7),...w(8,136),...w(17,8),...w(16,3),...wait,
      ...w(16,35),...w(20,8),...w(9,192),...wait,...w(20,2),...wait,...w(16,3),...wait,...wait,...wait,0x66];
    const buffer=Buffer.concat([header,Buffer.from(commands)]);
    buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'ws-stereo-voice.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const panel=page.locator('.wonderswan-monitor'),toggle=panel.getByRole('checkbox',{name:/Voice PCM/});
    assert.equal(await toggle.isChecked(),false);
    await toggle.check();
    await play.click();
    await page.waitForFunction(()=>{
      const row=document.querySelector('.wonderswan-monitor tbody tr:nth-child(2)');
      if(row?.cells[1].textContent!=='Voice PCM')return false;
      const plots=row.querySelectorAll('canvas');
      const pixel=(plot,y)=>plot.getContext('2d').getImageData(96,y,1,1).data[0];
      return pixel(plots[0],10)===165 && pixel(plots[1],20)===165;
    });
    await pause.click();
    for(const [seconds,mode,left,right] of [[.5,'Wave',20,20],[1.5,'Voice PCM',10,20],
      [2.5,'Voice PCM',20,10],[4,'Wave',20,20],[1.5,'Voice PCM',10,20]]){
      await movePosition(seconds);
      await page.waitForFunction(({mode,left,right})=>{
        const rows=document.querySelectorAll('.wonderswan-monitor tbody tr');
        const plots=rows[1].querySelectorAll('canvas');
        const pixel=(plot,y)=>plot.getContext('2d').getImageData(96,y,1,1).data[0];
        return rows[0].cells[1].textContent==='Wave' && rows[0].cells[6].textContent==='On'
          && rows[1].cells[1].textContent===mode && plots[0].offsetWidth>0
          && pixel(plots[0],left)===165 && pixel(plots[1],right)===165;
      },{mode,left,right});
    }
    await toggle.uncheck();assert(await panel.locator('canvas').first().isHidden());
    await stop.click();
    console.log('WonderSwan CH2 stereo Voice PCM follows mode changes and paused seeks');
  }
  {
    const {buffer}=wonderSwanSweepFixture();
    await page.locator('#fileInput').setInputFiles({name:'ws-sweep.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const panel=page.locator('.wonderswan-monitor');
    await panel.getByRole('button',{name:'CH3',exact:true}).click();
    const history=panel.getByRole('checkbox',{name:/Show pitch history/});
    assert.equal(await history.isChecked(),false);
    await play.click();await panel.locator('output').filter({hasText:/Period .* Hz/}).waitFor();await pause.click();
    await history.check();
    for(const [seconds,period] of [[.4,412],[.5,404],[1.6,412],[.4,412]]){
      await movePosition(seconds);
      await panel.locator('output').filter({hasText:'Period '+period+' clocks'}).waitFor();
      await page.waitForFunction(()=>{
        const plot=document.querySelector('canvas[aria-label="CH3 pitch history"]');
        if(!plot?.offsetWidth)return false;
        const pixels=plot.getContext('2d').getImageData(0,0,plot.width,plot.height).data;
        return pixels.some((v,i)=>i%4===3 && v>0);
      });
    }
    await page.locator('#noteishTab').click();await page.locator('#notePitchTab').click();
    const ch3=page.locator('#noteishGrid .noteish-meta').nth(2);
    for(const [seconds,reg] of [[.5,1644],[1.6,1636],[.4,1636]]){
      await movePosition(seconds);
      await ch3.filter({hasText:'FREQ '+reg}).waitFor();
    }
    await stop.click();
    console.log('WonderSwan CH3 rising and falling sweep periods and history follow paused seeks');
  }
  {
    const header=Buffer.alloc(256);
    header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
    header.writeUInt32LE(0x40000000+1789773,0xb0);header.writeUInt32LE(6*44100,0x18);
    const wait=Array(60).fill(0x62),write=(address,value)=>[0xbb,address,value];
    const commands=[...write(0,80),...write(1,0xaa),...write(0x81,0x10),...wait,
      ...write(0,65),...write(0x81,0x15),...wait,...write(0,55),...write(0x81,0x1f),...wait,
      ...write(0x81,0xaf),...wait,...wait,...wait,0x66];
    const buffer=Buffer.concat([header,Buffer.from(commands)]);buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'dual-pokey-levels.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const selectChip=i=>page.locator('#chipMonitorTabs').getByRole('tab',{name:'POKEY '+i,exact:true}).click();
    const toggle=page.getByRole('checkbox',{name:/Show volume-only DAC levels/});
    async function checkLevels(chip,firstY){
      await page.waitForFunction(({chip,firstY})=>[1,2,3,4].every(ch=>{
        const plot=document.querySelector(`canvas[aria-label="POKEY ${chip} CH${ch} volume-only DAC level"]`);
        return plot?.offsetWidth && plot.getContext('2d').getImageData(128,ch===1?firstY:20,1,1).data[0]===165;
      }),{chip,firstY});
    }
    await selectChip(2);assert.equal(await toggle.isChecked(),false);await toggle.check();
    await play.click();await checkLevels(2,13);await pause.click();
    for(const [seconds,y] of [[2.5,1],[4,20],[1.5,13]]){
      await movePosition(seconds);await checkLevels(2,y);
    }
    await selectChip(1);assert.equal(await toggle.isChecked(),false);await toggle.check();
    await checkLevels(1,20);await selectChip(2);await checkLevels(2,13);
    await toggle.uncheck();assert(await page.locator('canvas[aria-label="POKEY 2 CH1 volume-only DAC level"]').isHidden());
    await stop.click();
    console.log('Dual POKEY per-channel DAC levels follow playback, chip switches and paused seeks');
  }
  {
    const header=Buffer.alloc(256),write=(r,v)=>[0xa0,r,v],wait=Array(60).fill(0x62);
    header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
    header.writeUInt32LE(1411200,0x74);header[0x79]=1;header.writeUInt32LE(4*44100,0x18);
    const commands=[...write(0,100),...write(2,150),...write(4,200),...write(7,56),
      ...write(8,16),...write(9,8),...write(10,16),...write(11,157),...write(12,8),
      ...write(13,0),...wait,...write(13,0),...wait,...wait,...wait,0x66];
    const buffer=Buffer.concat([header,Buffer.from(commands)]);buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'shared-envelope.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const toggle=page.getByRole('checkbox',{name:/Show shared envelope/});
    assert.equal(await toggle.isChecked(),false);await toggle.check();
    const plot=page.locator('canvas[aria-label="Shared envelope level"]');
    await play.click();
    const level=n=>page.waitForFunction(n=>{
      const plot=document.querySelector('canvas[aria-label="Shared envelope level"]');
      return plot?.offsetWidth && plot.previousElementSibling.textContent.includes('A · ENV　B · Vol 8　C · ENV　 Envelope '+n+'/15');
    },n);
    await level(0);
    await page.waitForFunction(()=>/Envelope (?:[1-9]|1[0-5])\/15/.test(document.querySelector('canvas[aria-label="Shared envelope level"]').previousElementSibling.textContent));
    await pause.click();
    for(const [seconds,n] of [[1.11,11],[.8,0],[.11,11]]){
      await movePosition(seconds);await level(n);
      // At the middle of the 100 ms plot the ramp is two steps higher.
      const y=n===0?63:Math.floor(32-(2*(n+2)/15-1)*31);
      assert(await plot.evaluate((p,y)=>p.getContext('2d').getImageData(160,y,1,1).data[0]===165,y));
    }
    await toggle.uncheck();assert(await plot.isHidden());await stop.click();
    console.log('AY shared envelope retriggers on the same shape while B retains fixed volume');
  }
  {
    const header=Buffer.alloc(256),wait=Array(60).fill(0x62);
    header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
    header.writeUInt32LE(0x40000000+8000000,0x48);header.writeUInt32LE(4*44100,0x18);
    const setup=op=>[op,0,100,op,7,56,op,8,16,op,9,8,op,10,16,op,11,196,op,12,9,op,13,0];
    const buffer=Buffer.concat([header,Buffer.from([...setup(0x56),...setup(0xa6),...wait,
      0x56,13,0,...wait,...wait,...wait,0x66])]);buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'dual-opna-envelope.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    async function selectChip(index){
      await page.locator('#chipMonitorTabs').getByRole('tab',{name:'YM2608 '+index}).click();
      await page.getByRole('tab',{name:'SSG',exact:true}).click();
    }
    const toggle=page.getByRole('checkbox',{name:/Show shared envelope/});
    const level=n=>page.waitForFunction(n=>{
      const plot=[...document.querySelectorAll('canvas[aria-label="Shared envelope level"]')].find(p=>p.offsetWidth);
      return plot?.previousElementSibling.textContent.includes('A · ENV　B · Vol 8　C · ENV　 Envelope '+n+'/31');
    },n);
    await selectChip(1);assert.equal(await toggle.isChecked(),false);await toggle.check();
    await play.click();await level(0);
    await page.waitForFunction(()=>[...document.querySelectorAll('canvas[aria-label="Shared envelope level"]')]
      .some(p=>p.offsetWidth && /Envelope [1-9][0-9]*\/31/.test(p.previousElementSibling.textContent)));
    await pause.click();
    await movePosition(1.1);await level(21);
    await selectChip(2);await toggle.check();await level(0);
    await movePosition(.1);await level(21);
    await movePosition(1.1);await level(0);
    await selectChip(1);await level(21);await stop.click();
    console.log('Dual OPNA shared envelopes retain independent retriggers during playback and seeks');
  }
  {
    const header=(await readFile('test/fixtures/dual-psg.vgm')).subarray(0,256);
    header.writeUInt32LE(4*44100,0x18);
    const wait=Array(60).fill(0x62);
    const commands=[0x30,0x84,0x30,12,0x30,0x95,0x50,0xe4,0x50,0xf0,...wait,
      0x50,5,...wait,0x50,10,...wait,0x50,15,...wait,0x66];
    const buffer=Buffer.concat([header,Buffer.from(commands)]);buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'dual-psg-noise-fade.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const selectChip=i=>page.locator('#chipMonitorTabs').getByRole('tab',{name:'Sega PSG '+i,exact:true}).click();
    const toggle=page.getByRole('checkbox',{name:/Show volume history/});
    async function levels(expected){
      await page.waitForFunction(values=>values.every((value,ch)=>{
        const name=['Tone 1','Tone 2','Tone 3','Noise'][ch];
        const plot=[...document.querySelectorAll('canvas[aria-label="'+name+' attenuation history"]')].find(p=>p.offsetWidth);
        if(!plot || plot.parentNode.firstChild.textContent!==name+' · Attenuation '+value)return false;
        const y=Math.floor(16-Math.fround(1-2*value/15)*15);
        return plot.getContext('2d').getImageData(128,y,1,1).data[0]===165;
      }),expected);
    }
    await selectChip(1);assert.equal(await toggle.isChecked(),false);await toggle.check();
    await play.click();await levels([15,15,15,5]);await pause.click();
    await movePosition(2.5);await levels([15,15,15,10]);
    await selectChip(2);assert.equal(await toggle.isChecked(),false);await toggle.check();await levels([5,15,15,15]);
    await movePosition(.5);await levels([5,15,15,15]);await selectChip(1);await levels([15,15,15,0]);
    await toggle.uncheck();await stop.click();
    console.log('Dual Sega PSG noise attenuation and independent tone history follow playback and paused seeks');
  }
  {
    const header=Buffer.alloc(256),wait=Array(60).fill(0x62);
    header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
    header.writeUInt32LE(4194304,0x80);header.writeUInt32LE(4*44100,0x18);
    const w=(r,v)=>[0xb3,r,v];
    const commands=[...w(22,128),...w(20,119),...w(21,170),...w(6,128),...w(7,128),...w(8,180),...w(9,134),
      ...w(17,241),...w(18,35),...w(19,128),...wait,...w(19,128),...wait,...wait,...wait,0x66];
    const buffer=Buffer.concat([header,Buffer.from(commands)]);buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'dmg-envelope-retrigger.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const toggle=page.getByRole('checkbox',{name:/Show envelope history/});
    assert.equal(await toggle.isChecked(),false);await toggle.check();
    const noise=page.locator('canvas[aria-label="CH4 Noise envelope history"]');
    const label=noise.locator('..').locator('span');
    await play.click();await label.filter({hasText:'CH4 Noise · Envelope 0'}).waitFor();
    await page.waitForFunction(()=>/Envelope [1-9]/.test(document.querySelector('canvas[aria-label="CH4 Noise envelope history"]').parentNode.textContent));
    await pause.click();
    for(const [seconds,value,mid] of [[1.1,9,12],[.5,0,0],[.1,9,12]]){
      await movePosition(seconds);
      await label.filter({hasText:'CH4 Noise · Envelope '+value}).waitFor();
      const y=Math.floor(16-Math.fround(2*mid/15-1)*15);
      assert(await noise.evaluate((p,y)=>p.getContext('2d').getImageData(128,y,1,1).data[0]===165,y));
      assert(await page.getByText('CH2 Pulse · Envelope 8',{exact:true}).isVisible());
    }
    await toggle.uncheck();assert(await noise.isHidden());await stop.click();
    console.log('DMG noise envelope decay and retrigger follow playback and paused seeks with CH2 held');
  }
  {
    const header=Buffer.alloc(256),wait=Array(60).fill(0x62),w=(r,v)=>[0xb4,r,v];
    header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
    header.writeUInt32LE(1789773,0x84);header.writeUInt32LE(3*44100,0x18);
    const commands=[...w(21,11),...w(0,0xb8),...w(2,253),...w(3,8),...w(12,32),...w(14,5),
      ...w(15,8),...wait,...w(12,0x14),...wait,...w(12,32),...wait,0x66];
    const buffer=Buffer.concat([header,Buffer.from(commands)]);buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'nes-envelope-loop.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const toggle=page.getByRole('checkbox',{name:/Show envelope history/});
    assert.equal(await toggle.isChecked(),false);await toggle.check();
    async function checkLoop(loop){
      await page.waitForFunction(loop=>{
        const plot=document.querySelector('canvas[aria-label="Noise envelope history"]');
        if(!plot?.offsetWidth || !plot.parentNode.textContent.includes(loop?'Envelope · Loop':'Fixed 4'))return false;
        const ctx=plot.getContext('2d');
        const pixels=ctx.getImageData(0,0,256,32).data;
        const green=(x,y)=>pixels[(y*256+x)*4]===165;
        if(!loop)return green(16,23) && green(240,23);
        // With no new trigger, verify a bottom-to-top jump within the 100 ms window.
        for(let x=0;x<254;x++)if(green(x,31) && (green(x+1,1)||green(x+2,1)))return true;
        return false;
      },loop);
      assert(await page.getByText('Pulse 1 · Fixed 8',{exact:true}).isVisible());
    }
    await play.click();await checkLoop(true);await pause.click();
    await movePosition(1.5);await checkLoop(false);await movePosition(.5);await checkLoop(true);
    await toggle.uncheck();await stop.click();
    console.log('NES fixed pulse and looping noise envelope graphs follow playback and paused seeks');
  }
  {
    const {buffer}=nesNoiseLengthFixture();
    await page.locator('#fileInput').setInputFiles({name:'nes-noise-length.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const root=page.locator('#nesVoiceMonitor'),length=root.locator(':scope > output');
    await root.getByRole('button',{name:'Noise',exact:true}).click();
    assert.equal(await page.getByRole('checkbox',{name:/Show envelope history/}).isChecked(),false);
    await play.click();await length.filter({hasText:'Length 0 · Fixed 8'}).waitFor();await pause.click();
    await movePosition(1.4);await length.filter({hasText:/Length [1-9][0-9]* · Envelope 0/}).waitFor();
    await movePosition(.2);await length.filter({hasText:'Length 0 · Fixed 8'}).waitFor();
    await stop.click();
    console.log('NES Noise length and envelope distinguish two silence causes with history off');
  }
  {
    const {buffer}=nesPulseLengthFixture();
    await page.locator('#fileInput').setInputFiles({name:'nes-pulse-length.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const root=page.locator('#nesVoiceMonitor'),length=root.locator(':scope > output');
    await play.click();await length.filter({hasText:'Length expired'}).waitFor();await pause.click();
    await movePosition(.5);await length.filter({hasText:'Length expired'}).waitFor();
    await root.getByRole('button',{name:'Pulse 2'}).click();
    await length.filter({hasText:'40 ticks · held'}).waitFor();
    await root.getByRole('button',{name:'Pulse 1'}).click();
    await movePosition(.1);await length.filter({hasText:/Length · [1-9]/}).waitFor();
    await page.locator('#noteishTab').click();await page.locator('#notePitchTab').click();
    const gates=page.locator('#noteishGrid .noteish-state');
    for(const [time,gate] of [[.5,'key off'],[1.1,'key on'],[1.5,'key off']]){
      await movePosition(time);
      await gates.nth(0).filter({hasText:gate}).waitFor();await gates.nth(1).filter({hasText:'key on'}).waitFor();
    }
    await stop.click();console.log('NES pulse length expiry, held counter and retrigger follow playback and seeks');
  }
  {
    const {buffer}=nesPulseSweepFixture();
    await page.locator('#fileInput').setInputFiles({name:'nes-pulse-sweep.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const pitches=page.getByLabel('Current pulse timers');
    await play.click();await pause.click();await movePosition(.1);
    await pitches.filter({hasText:/Pulse 1 · Timer 193 .*Pulse 2 · Timer 195 /}).waitFor();
    await movePosition(1.3);await pitches.filter({hasText:/Pulse 2 · Timer 253 /}).waitFor();
    await page.locator('#noteishTab').click();await page.locator('#notePitchTab').click();
    const freq=page.locator('#noteishGrid .noteish-meta');
    await movePosition(.1);
    await freq.nth(0).filter({hasText:'FREQ 193'}).waitFor();
    await freq.nth(1).filter({hasText:'FREQ 195'}).waitFor();
    await stop.click();console.log('NES pulse sweep timers and Note-ish pitches follow paused seeks');
  }
  {
    const {buffer}=nesTriangleGateFixture();
    await page.locator('#fileInput').setInputFiles({name:'nes-triangle-gates.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const root=page.locator('#nesVoiceMonitor'),length=root.locator(':scope > output');
    await root.getByRole('button',{name:'Triangle',exact:true}).click();
    await play.click();await length.filter({hasText:'Linear expired'}).waitFor();await pause.click();
    await movePosition(1.3);await length.filter({hasText:/Length 0 · Linear [1-9][0-9]* · Length expired/}).waitFor();
    await movePosition(.3);await length.filter({hasText:/Length [1-9][0-9]* · Linear 0 · Linear expired/}).waitFor();
    await page.locator('#noteishTab').click();await page.locator('#notePitchTab').click();
    const gate=page.locator('#noteishGrid .noteish-state').nth(2);
    for(const [time,label] of [[.1,'key on'],[.3,'key off'],[1.1,'key on'],[1.3,'key off']]){
      await movePosition(time);await gate.filter({hasText:label}).waitFor();
    }
    await stop.click();console.log('NES Triangle length and linear gates follow playback and paused seeks');
  }
  {
    const {buffer}=fdsModulationFixture();
    await page.locator('#fileInput').setInputFiles({name:'fds-swell-vibrato.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    await page.getByRole('button',{name:'FDS',exact:true}).click();
    const toggle=page.getByRole('checkbox',{name:/Show modulation history/});
    assert.equal(await toggle.isChecked(),false);await toggle.check();
    const wave=page.locator('canvas[aria-label="FDS Wave RAM"]');
    const original=await wave.evaluate(c=>c.toDataURL());
    async function checkShape(vibrato){
      await page.waitForFunction(vibrato=>{
        function bounds(label){
          const c=document.querySelector('canvas[aria-label="'+label+'"]');
          if(!c?.offsetWidth)return [];
          const pix=c.getContext('2d').getImageData(0,0,c.width,c.height).data,ys=[];
          for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)if(pix[(y*c.width+x)*4]===165){ys.push(y);break;}
          return [ys[0],ys.at(-1)];
        }
        const [g0,g1]=bounds('FDS volume gain history'),[p0,p1]=bounds('FDS pitch offset history');
        return vibrato ? g0===1 && g1===1 && p0<20 && p1>28 : g1-g0>12 && p0===24 && p1===24;
      },vibrato);
      assert.equal(await wave.evaluate(c=>c.toDataURL()),original);
    }
    await play.click();await checkShape(false);await checkShape(true);await pause.click();
    await movePosition(.5);await checkShape(false);await movePosition(1.8);await checkShape(true);
    await toggle.uncheck();await stop.click();
    console.log('FDS wave RAM stays fixed while gain and pitch histories follow playback and seeks');
  }
  {
    const {buffer}=dmgSweepFixture();
    await page.locator('#fileInput').setInputFiles({name:'dmg-ch1-sweep.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const ch1=page.locator('#gameboyChannels section.channel-card').first();
    const toggle=ch1.getByRole('checkbox',{name:/Show sweep history/}),output=ch1.locator('output');
    assert.equal(await toggle.isChecked(),false);await toggle.check();
    await play.click();await output.filter({hasText:'Sweep overflow'}).waitFor();await pause.click();
    await movePosition(.3);await output.filter({hasText:/Sweep overflow.*Last 239.2 Hz/}).waitFor();
    const plot=ch1.locator('canvas');
    await page.waitForFunction(c=>{
      const {data}=c.getContext('2d').getImageData(0,0,c.width,c.height);
      const marker=Array.from({length:c.width},(_,x)=>x).find(x=>data[x*4]===255);
      if(!marker || marker>c.width-4)return false;
      for(let y=1;y<c.height;y++)for(let x=marker+2;x<c.width;x++){
        if(data[4*(y*c.width+x)+1]>100)return false;
      }
      return true;
    },await plot.elementHandle());
    await movePosition(.1);await output.filter({hasText:/^154.6 Hz$/}).waitFor();
    await movePosition(1.3);await output.filter({hasText:/Sweep overflow · 1\./}).waitFor();
    await toggle.uncheck();
    await page.locator('#noteishTab').click();
    await page.locator('#notePitchTab').click();
    const gates=page.locator('#noteishGrid .noteish-state');
    for(const [position,gate,freq] of [[.1,'key on',1200],[.3,'key off'],[1.1,'key on',1200],[1.3,'key off']]){
      await movePosition(position);
      await gates.nth(0).filter({hasText:gate}).waitFor();
      if(freq)await page.locator('#noteishGrid .noteish-meta').first().filter({hasText:'FREQ '+freq}).waitFor();
      await gates.nth(1).filter({hasText:'key on'}).waitFor();
    }
    await page.locator('#noteLiveTab').click();
    await page.waitForFunction(()=>{
      const path=document.querySelector('#noteishOverview path')?.getAttribute('d') ?? '';
      return (path.match(/H/g) ?? []).length>=4;
    });
    await stop.click();
    console.log('DMG CH1 sweep staircase and overflow cutoff follow playback and paused seeks');
  }
  {
    const {buffer}=dmgLengthFixture();
    await page.locator('#fileInput').setInputFiles({name:'dmg-length-cut.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const counters=page.locator('#gameboyChannels [data-length-counter]');
    await page.getByRole('checkbox',{name:/Show envelope history/}).check();
    await play.click();
    await counters.first().filter({hasText:'Length expired'}).waitFor();await pause.click();
    await movePosition(.3);
    for(const ch of [1,2])assert(await page.getByText('CH'+ch+' Pulse · Envelope 8',{exact:true}).isVisible());
    assert(await counters.nth(1).isHidden());
    await movePosition(.1);await counters.first().filter({hasText:'38 ticks'}).waitFor();
    await movePosition(1.1);await counters.first().filter({hasText:'7 ticks'}).waitFor();
    await movePosition(.3);await counters.first().filter({hasText:'Length expired'}).waitFor();
    await page.locator('#noteishTab').click();
    await page.locator('#notePitchTab').click();
    const gates=page.locator('#noteishGrid .noteish-state');
    await gates.nth(0).filter({hasText:'key off'}).waitFor();
    await gates.nth(1).filter({hasText:'key on'}).waitFor();
    await movePosition(.1);
    await gates.nth(0).filter({hasText:'key on'}).waitFor();
    await stop.click();
    console.log('DMG length cutoff with both pulse envelopes at 8 follows playback, reload and seeks');
  }
  {
    const upload = amplitude => [0x67,0x66,0xc1,5,0,0,0,0,0x35,amplitude,amplitude,0xff];
    const commands = [...upload(0x88),0xb1,7,0xc2,0xb1,0,0xff,0xb1,6,0x35,0xb1,5,0x35,0xb1,3,8,0xb1,1,0xa4,0xb1,8,0xfb,
      ...Array(120).fill(0x62),0xb1,8,0xff,...upload(0xe0),0xb1,8,0xfb,...Array(180).fill(0x62),0x66];
    const buffer = Buffer.concat([opn.subarray(0,0xc8),Buffer.from(commands)]);
    buffer.writeUInt32LE(buffer.length-4,4); buffer.writeUInt32LE(12500000,0x6c); buffer.writeUInt32LE(0,0x0c);
    await page.locator('#fileInput').setInputFiles({name:'pcm.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    await page.locator('#chipMonitorTabs').getByRole('tab',{name:'RF5C164'}).click();
    await play.click();
    const rows = page.locator('#pcmChannels tbody tr');
    await rows.nth(2).getByText('0x3500',{exact:true}).first().waitFor();
    assert.equal(await rows.count(),8);
    await checkMonitorMute(rows.nth(2).locator('th button'), 'PCM 3');
    assert.deepEqual(await rows.nth(2).locator('td').allTextContents(),['ON','255','4','10','2048','0x3500','0x3500','Open sample']);
    await pause.click();
    assert(await rows.first().getByRole('button',{name:'Open sample'}).isDisabled());
    const waveMonitor = page.locator('#rf5c164WaveMonitor');
    const allWaves = waveMonitor.getByRole('checkbox',{name:'Show all PCM waveforms'});
    assert.equal(await allWaves.isChecked(),false);
    assert.equal(await waveMonitor.locator('canvas').count(),1);
    await allWaves.check();
    assert.equal(await rows.locator('th canvas:visible').count(),8);
    const pcm3 = rows.nth(2).getByLabel('PCM3 sample waveform');
    await movePosition(.5);
    await page.waitForTimeout(250);
    const beforeUpload = await pcm3.evaluate(canvas=>canvas.toDataURL());
    await movePosition(3);
    await page.waitForFunction(image=>document.querySelector('[aria-label="PCM3 sample waveform"]').toDataURL()!==image,beforeUpload);
    await allWaves.uncheck();
    assert.equal(await rows.locator('canvas').count(),0);
    assert.equal(await waveMonitor.locator('canvas:visible').count(),1);
    async function previewAt(seconds, occurrence) {
      await movePosition(seconds);
      await page.waitForFunction(()=>!document.querySelector('#playbackSeek').disabled);
      await rows.nth(2).getByRole('button',{name:'Open sample'}).click();
      const detail=page.locator('#sampleExplorerPanel details[open]');
      await detail.locator('summary').waitFor();
      assert.match(await detail.locator('option:checked').innerText(),occurrence);
      await page.evaluate(()=>window.testPeak=0);
      await detail.getByRole('button',{name:/Preview centered/}).click();
      await page.waitForFunction(()=>window.testPeak>0);
      const peak=await page.evaluate(()=>window.testPeak);
      await page.locator('#operatorInfoTab').click();
      return peak;
    }
    const loud=await previewAt(3,/2.000 s/);
    const quiet=await previewAt(.5,/0.000 s/);
    assert(loud > quiet*2);
    console.log('RF5C164 paused seek selects and previews distinct RAM snapshots at the same address');
  }
  {
    const header = Buffer.from(opn.subarray(0,0xc8));
    header.writeUInt32LE(0,0x0c); header.writeUInt32LE(0,0x2c);
    header.writeUInt32LE(4194304,0x80);
    const first = Array.from({length:16}, (_,i) => [0xb3,0x20+i,(i<<4)|(15-i)]).flat();
    const registers = [[0x16,128],[0,0x23],[1,0x80],[2,0xa3],[6,0x40],[7,0x68],
      [10,128],[12,0x40],[17,0xc2],[18,0x35],[4,0x80],[9,0x80],[19,0x80]];
    const commands = [...registers.flatMap(([r,v])=>[0xb3,r,v]),...first,...Array(60).fill(0x62),0xb3,19,0x80,...Array(60).fill(0x62),0xb3,0x20,0xab,0xb3,18,0x79,0xb3,19,0x80,...Array(180).fill(0x62),0x66];
    const buffer = Buffer.concat([header,Buffer.from(commands)]);
    buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'wave.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const readout = page.locator('#gameboyWaveValues');
    await readout.waitFor();
    assert.equal((await readout.innerText()).split(' ').filter(x=>x==='·').length,32);
    const cards = page.locator('#gameboyChannels section');
    for (const open of await cards.getByRole('button',{name:/^Open /}).all()) assert(await open.isDisabled());
    await play.click();
    const checkWave = prefix => page.waitForFunction(prefix =>
      document.querySelector('#gameboyWaveValues').textContent.startsWith(prefix), prefix);
    await checkWave('0 F 1 E');
    await pause.click();
    const canvas = page.locator('#gameboyWaveCanvas');
    const values = i => cards.nth(i).locator('dd').allTextContents();
    assert.deepEqual(await values(0),['50%','10','Fade out','3','2','Up','3']);
    assert.deepEqual(await values(1),['25%','6','Fade in','0 · hold']);
    assert.deepEqual(await values(2),['50%','ON']);
    const earlyNoise = ['15-bit','5','3','12','Fade out','2'];
    assert.deepEqual(await values(3),earlyNoise);
    await checkMonitorMute(cards.nth(3).getByRole('button',{name:'CH4 · Noise'}), 'CH4');
    const firstImage = await canvas.evaluate(el => el.toDataURL());
    await movePosition(3); await checkWave('A B 1 E');
    assert.deepEqual(await values(3),['7-bit','1','7','12','Fade out','2']);
    assert(await cards.nth(3).locator('dd').first().evaluate(el=>el.getAnimations().length>0));
    assert.notEqual(await canvas.evaluate(el => el.toDataURL()),firstImage);
    await movePosition(.5); await checkWave('0 F 1 E');
    assert.deepEqual(await values(3),earlyNoise);
    assert.equal(await canvas.evaluate(el => el.toDataURL()),firstImage);
    async function openInstrument(channel) {
      await cards.nth(channel-1).getByRole('button',{name:channel===3?'Open wave':'Open voice'}).click();
      const row = page.locator('#gbInstrument0 details[open]');
      await row.locator('summary').waitFor();
      assert(await row.locator('summary').evaluate(el=>el===document.activeElement));
      return row;
    }
    for (const channel of [1,2,3]) {
      const row=await openInstrument(channel);
      assert.match(await row.locator('summary').innerText(), new RegExp('CH'+channel));
      if(channel===3) assert.match(await row.locator('textarea').inputValue(),/setWaveform\(\[0, 15/);
      await page.locator('#operatorInfoTab').click();
    }
    const triggerEnds = commands.flatMap((v,i) => v===0xb3 && commands[i+1]===19 && commands[i+2]===0x80
      ? [header.length+i+3] : []);
    for (const [position, occurrence, width] of [[3,'2.000',7],[1.5,'1.000',15],[.5,'0.000',15]]) {
      await movePosition(position);
      await page.waitForFunction(()=>!document.querySelector('#playbackSeek').disabled);
      const expected = 'voice/' + triggerEnds[Number(occurrence)];
      await page.waitForFunction(key=>document.querySelector('#gameboyChannels section:last-child [data-instrument-key]').dataset.instrumentKey===key,expected);
      const row = await openInstrument(4);
      assert((await row.locator('option:checked').innerText()).startsWith(occurrence+' s'));
      assert.match(await row.locator('textarea').inputValue(),new RegExp('"width": '+width));
      await page.locator('#operatorInfoTab').click();
    }
    console.log('Game Boy SoundChip opens current waves and exact pulse/noise occurrences after paused seeks');
  }
  {
    const header = Buffer.from(opn.subarray(0,0xc8));
    header.writeUInt32LE(0,0x0c);
    header.writeUInt32LE(0,0x2c);
    header.writeUInt32LE(0x40000000+4194304,0x80);
    const pulse = [0xb3,1,0x80,0xb3,2,0xa2,0xb3,4,0x80];
    const noise2 = [0xb3,0x91,0xc2,0xb3,0x92,0x79,0xb3,0x93,0x80];
    const buffer = Buffer.concat([header,Buffer.from([...pulse,...noise2,0x62,0x66])]);
    buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'dual-dmg.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#tfiInfoTab').click();
    assert(await page.locator('#sampleExplorerTab').isDisabled());
    const tabs = page.getByRole('tablist',{name:'Instrument sound chips'});
    for (const [i,kind] of ['Pulse CH1','Noise CH4'].entries()) {
      await tabs.getByRole('tab',{name:'Game Boy DMG '+(i+1)}).click();
      const panel = page.locator('#gbInstrument'+i);
      await panel.getByRole('button',{name:'Analyze Game Boy voices'}).click();
      await panel.getByRole('heading',{name:kind}).waitFor();
      assert.equal(await panel.locator('details').count(),1);
    }
    header.writeUInt32LE(4194304,0x80);
    header.writeUInt32LE(7670454,0x2c);
    const mixed = Buffer.concat([header,Buffer.from([0x52,0x28,0xf0,...pulse,0x62,0x66])]);
    mixed.writeUInt32LE(mixed.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:'genesis-dmg.vgm',mimeType:'application/octet-stream',buffer:mixed});
    await page.locator('#tfiInfoTab').click();
    await tabs.getByRole('tab',{name:'YM2612',exact:true}).click();
    assert(await page.locator('#tfiInfoPanel').isVisible());
    await tabs.getByRole('tab',{name:'Game Boy DMG',exact:true}).click();
    await page.locator('#gbInstrument0').getByRole('button',{name:'Analyze Game Boy voices'}).click();
    await page.locator('#gbInstrument0').getByRole('heading',{name:'Pulse CH1'}).waitFor();
    assert(await page.locator('#tfiInfoPanel').isHidden());
    console.log('Instrument switches between chip families and isolates both Game Boy APUs');
  }
  {
    const open = async file => {
      await page.locator('#fileInput').setInputFiles('test/fixtures/'+file+'.vgm');
      await page.locator('#operatorInfoTab').click();
    };
    const selectChip = n => page.locator('#chipMonitorTabs').getByRole('tab',{name:'Game Boy DMG '+n}).click();
    const second = dockChannels.getByRole('group',{name:'Game Boy DMG 2',exact:true});
    const cards = page.locator('#gameboyChannels section');
    await open('dual-dmg');
    await selectChip(2);
    await play.click();
    await cards.first().getByText('25%',{exact:true}).waitFor();
    await pause.click();
    await second.getByRole('button',{name:'CH1',exact:true}).click();
    assert.equal(await cards.first().locator('button').first().getAttribute('aria-pressed'),'false');
    await selectChip(1);
    await cards.first().getByText('50%',{exact:true}).waitFor();
    assert.equal(await cards.first().locator('button').first().getAttribute('aria-pressed'),'true');
    await selectChip(2);
    await cards.first().locator('button').first().click();
    assert.equal(await second.getByRole('button',{name:'CH1',exact:true}).getAttribute('aria-pressed'),'true');
    await stop.click();

    await open('dual-dmg-wave');
    await selectChip(1);
    await play.click();
    const wave = page.locator('#gameboyWaveValues');
    await wave.filter({hasText:/^0 0 1 1/}).waitFor();
    await pause.click();
    const image = () => page.locator('#gameboyWaveCanvas').evaluate(el=>el.toDataURL());
    const initial = await image();
    await selectChip(2);
    await wave.filter({hasText:/^F F E E/}).waitFor();
    assert.notEqual(await image(),initial);
    await movePosition(1.5);
    await wave.filter({hasText:/^F 0 F 0/}).waitFor();
    await cards.nth(2).getByRole('button',{name:'Open wave'}).click();
    await page.locator('#gbInstrument1 details[open] summary').waitFor();
    assert.match(await page.locator('#gbInstrument1 details[open] textarea').inputValue(),/setWaveform\(\[15, 0, 15, 0/);
    await page.locator('#operatorInfoTab').click();
    await selectChip(1);
    await wave.filter({hasText:/^0 F 0 F/}).waitFor();
    await movePosition(.25);
    await wave.filter({hasText:/^0 0 1 1/}).waitFor();
    assert.equal(await image(),initial);
    await stop.click();
    console.log('Dual DMG duty, mute synchronization, wave RAM, seek and per-APU Instrument passed');
  }
  for (const chip of ['YM2151','YM2164']) {
    const header = Buffer.from(opn.subarray(0,0xc8));
    header.writeUInt32LE(0,0x0c); header.writeUInt32LE(0,0x2c);
    header.writeUInt32LE(4000000+(chip==='YM2164'?0x80000000:0),0x30);
    const buffer=Buffer.concat([header,Buffer.from([0x54,0x27,0xcf,0x54,0x67,37,0x54,8,0x7f,...Array(300).fill(0x62),0x66])]);
    buffer.writeUInt32LE(buffer.length-4,4);
    await page.locator('#fileInput').setInputFiles({name:chip+'.vgm',mimeType:'application/octet-stream',buffer});
    await page.locator('#operatorInfoTab').click();
    const tab=page.locator('#chipMonitorTabs').getByRole('tab',{name:chip,exact:true});
    await tab.click();
    const panel=page.locator('#'+await tab.getAttribute('aria-controls'));
    const ch=panel.getByRole('button',{name:'CH8',exact:true});await ch.click();
    await play.click();
    await panel.getByText('Algorithm 7',{exact:true}).waitFor();
    assert(await ch.evaluate(el=>el.classList.contains('is-key-on')));
    const table = panel.locator('.fm-operator-values table');
    const tl = (await table.getByRole('columnheader').allTextContents()).indexOf('TL');
    assert.ok(tl >= 0);
    const op1 = table.getByRole('row').filter({hasText:'OP1 · M1'});
    assert.equal(await op1.getByRole('cell').nth(tl).innerText(),'37');
    const envelope = panel.locator('details').filter({has:page.locator('[data-operator-envelope]')});
    if (!await envelope.evaluate(el => el.open)) await envelope.locator('summary').click();
    assert(await envelope.locator('canvas').isVisible());
    await pause.click();
    console.log(chip+' CH8 register table and envelope passed');
  }
  {
    async function loadTabFixture(chip,clockOffset,clock,writes){
      const header=Buffer.alloc(256);
      header.write('Vgm ');header.writeUInt32LE(0x171,8);header.writeUInt32LE(0xcc,0x34);
      header.writeUInt32LE(clock,clockOffset);header.writeUInt32LE(44100*5,0x18);
      const buffer=Buffer.concat([header,Buffer.from([...writes,...Array(300).fill(0x62),0x66])]);
      buffer.writeUInt32LE(buffer.length-4,4);
      const name='tabs-'+chip+'.vgm';
      await page.locator('#fileInput').setInputFiles({name,mimeType:'application/octet-stream',buffer});
      await page.locator('#status').filter({hasText:'Parsed '+name}).waitFor({state:'attached'});
    }
    await loadTabFixture('opm',0x30,4000000,[0x54,0x20,0xc7]);
    const sound=page.locator('#operatorInfoTab'),instrument=page.locator('#tfiInfoTab');
    await sound.click();await play.click();await pause.click();
    assert.equal(await sound.getAttribute('aria-selected'),'true');
    await stop.click();await instrument.click();
    await page.locator('#opmInfoPanel').waitFor();
    await loadTabFixture('opl',0x50,3579545,[0x5b,0x20,1]);
    await page.locator('#sbiInfoPanel').waitFor();
    assert.equal(await instrument.getAttribute('aria-selected'),'true');
    assert(await page.locator('#opmInfoPanel').isHidden());
    await loadTabFixture('dmg',0x80,4194304,[0xb3,1,0x80,0xb3,2,0xa2,0xb3,4,0x80]);
    await page.locator('#gbInstrument0').waitFor();
    await play.click();await pause.click();
    assert.equal(await instrument.getAttribute('aria-selected'),'true');
    assert(await page.locator('#gbInstrument0').isVisible());
    assert(await page.locator('#sbiInfoPanel').isHidden());
    await stop.click();
    console.log('YM2151 SoundChip, OPM to OPL Instrument switching and Game Boy Instrument persist');
  }
  await page.locator('#fileInput').setInputFiles({name:'original-vsu.vgm',mimeType:'application/octet-stream',buffer:vsu});
  await page.waitForFunction(() => document.querySelector('#parsedOutputTab').ariaSelected === 'true' && !document.querySelector('#playButton').disabled);
  assert.ok(await page.locator('#noteishTab').isEnabled());
  assert.ok(await page.locator('#tfiInfoTab').isEnabled());
  assert.ok(await page.locator('#sheetMusicTab').isEnabled());
  assert.ok(await page.locator('#sampleExplorerTab').isDisabled());
  assert.equal(await page.locator('#parsedOutputTab').getAttribute('aria-selected'),'true');
  assert.ok(await page.locator('#operatorInfoPanel').isHidden());
  await page.locator('#sheetMusicTab').click();
  await page.locator('#showSheetMusicButton').click();
  const channels = page.locator('#musicSheetChannels input');
  await page.locator('#musicSheetExportDialog').waitFor();
  assert.equal(await channels.count(),5);
  for (let i = 0; i < 5; i++) await channels.nth(i).setChecked(i === 0);
  await page.locator('#musicSheetExportDialog [value=preview]').click();
  await page.locator('#sheetMusicPanel [data-pages] svg').first().waitFor();
  await page.locator('#showSheetMusicButton').click();
  await channels.nth(0).uncheck();
  await channels.nth(4).check();
  const [sheet] = await Promise.all([page.waitForEvent('download'), page.locator('#musicSheetExportDialog [value=export]').click()]);
  const xml = await readFile(await sheet.path(),'utf8');
  assert.deepEqual([...xml.matchAll(/<part-name>(.*?)<\/part-name>/g)].map(m=>m[1]),['VSU CH5']);
  assert.ok(xml.includes('<pitch>'));
  await page.locator('#exportTab').click();
  await page.locator('#exportLilyPondButton').click();
  const lilyChannels = page.locator('#lilyPondChannels input');
  assert.equal(await lilyChannels.count(),5);
  for (let i = 0; i < 5; i++) await lilyChannels.nth(i).setChecked(i === 4);
  const [lily] = await Promise.all([page.waitForEvent('download'),page.locator('#lilyPondExportDialog [value=export]').click()]);
  assert.equal(lily.suggestedFilename(),'original-vsu.ly');
  const notation = await readFile(await lily.path(),'utf8');
  assert.deepEqual([...notation.matchAll(/instrumentName = "([^"]+)"/g)].map(m=>m[1]),['VSU CH5']);
  await page.locator('#exportMidiButton').click();
  const [vsuMidi] = await Promise.all([page.waitForEvent('download',{timeout:10000}),
    page.locator('#midiExportDialog [value=export]').click()]);
  const smf = await readFile(await vsuMidi.path());
  assert.equal(vsuMidi.suggestedFilename(),'original-vsu.mid');
  assert.equal(smf.toString('ascii',0,4),'MThd');
  assert.equal(smf.readUInt16BE(10),6);
  const [vsuArchive] = await Promise.all([page.waitForEvent('download'),page.locator('#exportVsuPresets').click()]);
  assert.equal(vsuArchive.suggestedFilename(),'original-vsu_vsu_presets.zip');
  const patches = Object.entries(unzipSync(await readFile(await vsuArchive.path()))).map(([name,bytes]) => {
    assert.match(name,/^\d{3} (Wave|Noise|Sweep|Modulation) CH[1-6]\.vsu\.json$/);
    return validateVsuPatch(JSON.parse(new TextDecoder().decode(bytes)));
  });
  assert.deepEqual(patches.map(p => p.preferredChannel),[0,1,5,5]);
  assert.deepEqual(patches.slice(-2).map(p => p.noise.frequency),[0,64]);
  await page.locator('#playlistTab').click();
  await play.click();
  await page.waitForFunction(() => {
    const pcm = new Float32Array(2048);
    window.testMeter?.getFloatTimeDomainData(pcm);
    return pcm.some(value=>Math.abs(value)>0.00001);
  },null,{timeout:5000});
  await pause.click();
  await play.filter({hasText:'Resume'}).waitFor();
  await page.locator('#operatorInfoTab').click();
  const vsuPanel = page.locator('#vsuVoicePanel');
  await vsuPanel.getByRole('button',{name:'CH5',exact:true}).click();
  await vsuPanel.getByText('up · shift 2',{exact:true}).waitFor();
  assert.ok(await vsuPanel.locator('canvas').first().isVisible());
  const pitchToggle = vsuPanel.getByRole('checkbox',{name:'Show CH5 pitch history'});
  assert.equal(await pitchToggle.isChecked(),false);
  await pitchToggle.check();
  const trace = vsuPanel.locator('figure canvas');
  await trace.waitFor();
  async function pitchTraceAt(seconds, label) {
    await movePosition(seconds);
    await vsuPanel.locator('figcaption').filter({hasText:label}).waitFor();
    return trace.evaluate(canvas => canvas.toDataURL());
  }
  await pitchTraceAt(.8,'CH5 idle');
  const sweepTrace = await pitchTraceAt(.25,'81.4 –');
  const modulationTrace = await pitchTraceAt(2.1,'78.8 – 84.2 Hz');
  assert.notEqual(modulationTrace,sweepTrace);
  assert.equal(await pitchTraceAt(.25,'81.4 –'),sweepTrace);
  await vsuPanel.getByRole('button',{name:'CH6',exact:true}).click();
  await vsuPanel.getByText('Noise tap',{exact:true}).waitFor();
  assert.equal(await vsuPanel.locator('dt').filter({hasText:'Noise tap'}).evaluate(dt=>dt.nextElementSibling.textContent),'5');
  assert.ok(await vsuPanel.locator('canvas').first().isHidden());
  await page.locator('#noteishTab').click();
  const vsuNotes = page.locator('#vsuNotesPanel .noteish-note');
  await vsuNotes.nth(1).filter({hasText:'C5'}).waitFor();
  const chord = await vsuNotes.allTextContents();
  assert.deepEqual(chord, ['A4','C5','—','—','—','Noise']);
  await movePosition(2.1);
  await vsuNotes.nth(1).filter({hasText:'—'}).waitFor();
  assert.match(await vsuNotes.nth(4).textContent(), /^[DEF]/);
  assert.equal(await vsuNotes.nth(5).textContent(),'—');
  await movePosition(.25);
  await vsuNotes.nth(5).filter({hasText:'Noise'}).waitFor();
  assert.deepEqual(await vsuNotes.allTextContents(),chord);
  const views = page.locator('#vsuNotesPanel');
  const chart = views.locator('[data-chart-area] canvas');
  await views.getByRole('button',{name:'Song Timeline'}).click();
  await chart.waitFor();
  await play.click();
  await pause.waitFor({state:'visible'});
  const box = await chart.boundingBox();
  await chart.click({position:{x:box.width * .71,y:180}});
  await play.filter({hasText:'Resume'}).waitFor();
  const selectedTick = await views.locator('input[type=range]').inputValue();
  const row = views.getByRole('button',{name:'CH5',exact:true});
  assert.equal(await row.getAttribute('aria-pressed'),'true');
  await views.getByRole('button',{name:'Open CH5 in SoundChip'}).click();
  await vsuPanel.getByText('Modulation RAM',{exact:true}).waitFor();
  assert.equal(await vsuPanel.getByRole('button',{name:'CH5',exact:true}).getAttribute('aria-pressed'),'true');
  await page.locator('#noteishTab').click();
  await chart.waitFor();
  assert.equal(await row.getAttribute('aria-pressed'),'true');
  assert.equal(await views.locator('input[type=range]').inputValue(),selectedTick);
  await views.getByRole('button',{name:'Live',exact:true}).click();
  await vsuNotes.nth(4).filter({hasText:/^[DEF]/}).waitFor();
  assert.equal(await vsuNotes.nth(5).textContent(),'—');
  await views.getByRole('button',{name:'Song Timeline'}).click();
  await chart.click({position:{x:box.width * .085,y:20}});
  await views.getByRole('button',{name:'Live',exact:true}).click();
  await vsuNotes.nth(5).filter({hasText:'Noise'}).waitFor();
  assert.deepEqual(await vsuNotes.allTextContents(),chord);
  await page.locator('#tfiInfoTab').click();
  const instruments = page.locator('#vsuInstrumentPanel');
  await instruments.getByRole('button',{name:'Inspect CH6 at 0.093 s'}).click();
  await vsuPanel.getByText('Noise tap',{exact:true}).waitFor();
  assert.equal(await vsuPanel.getByText('Frequency register',{exact:true}).evaluate(dt => dt.nextElementSibling.textContent),'64');
  assert.equal(await vsuPanel.getByRole('button',{name:'CH6',exact:true}).getAttribute('aria-pressed'),'true');
  await page.locator('#tfiInfoTab').click();
  await instruments.getByRole('button',{name:'Inspect CH1 at 0.000 s'}).waitFor();
  await page.locator('#noteishTab').click();
  await views.getByRole('button',{name:'Song Timeline'}).click();
  await chart.waitFor();
  assert.equal(await views.locator('input[type=range]').inputValue(),'4096');
  console.log('VSU Instrument first trigger, SoundChip channel and Song Timeline verified');
  await page.locator('#playlistTab').click();
  await stop.click();
  await checkConsoleMixer(6);
  await checkSeek();
  await play.click();
  await checkOutput(true);
  await page.waitForFunction(() => !document.querySelector('#pauseButton').disabled && !document.querySelector('#playbackSeek').disabled);
  await movePosition(1.8);
  await page.waitForFunction(() => +document.querySelector('#playbackSeek').value >= 1.9*44100);
  await checkOutput(false);
  await movePosition(.2);
  await checkOutput(true);
  await stop.click();
  await checkWav(true);
  await openOpnMonitor();
  console.log('VSU VGM and OPN tab switching passed');
  await page.locator('#playlistTab').click();
  const mainPlay = page.locator('#playButton');
  async function inspectPausedSid() {
    await page.locator('#operatorInfoTab').click();
    const panel = page.locator('#sidVoicePanel');
    await panel.locator('dt').filter({hasText:'Oscillator frequency'}).waitFor();
    await pause.click();
    await mainPlay.filter({hasText:'Resume'}).waitFor();
    const first = await panel.locator('dl').innerText();
    assert(first.includes('Filter inputs'));
    await panel.getByRole('button',{name:'CH3'}).click();
    await panel.getByRole('button',{name:'CH1'}).click();
    assert.equal(await panel.locator('dl').innerText(),first);
    await page.locator('#playlistTab').click();
  }
  for (const [path, model] of [['tone.sid','6581'],['rsid/irq.sid','6581'],['tone.sid','8580']]) {
    const buffer = await readFile(new URL('../docs/sid-player/demos/'+path,import.meta.url));
    // Exercise non-first default subtune, selection, and both model-specific WASMs.
    if (path === 'tone.sid') {
      buffer.writeUInt16BE(2,14); buffer.writeUInt16BE(2,16);
      if (model === '8580') buffer.writeUInt16BE((buffer.readUInt16BE(118)&~48)|32,118);
    }
    await page.locator('#fileInput').setInputFiles({name:'test.sid',mimeType:'application/octet-stream',buffer});
    await page.locator('#detectedChips').filter({hasText:model}).waitFor();
    if (path === 'tone.sid') {
      const subtunes = page.locator('#sidSubtune');
      assert.equal(await subtunes.inputValue(),'2');
      await subtunes.selectOption('1');
    }
    await page.evaluate(()=>window.testMeter=null);
    const checkLoading = path === 'tone.sid';
    const wasm = '**/generated/sid-analyzer/*.wasm';
    let releaseFetch;
    const released = new Promise(resolve => {releaseFetch = resolve;});
    if (checkLoading) await page.route(wasm,async route => {await released; await route.continue();});
    await mainPlay.click();
    if (checkLoading) {
      try {await page.locator('#fileLoadProgress').filter({hasText:'Loading SID audio engine'}).waitFor();}
      finally {releaseFetch();}

    }
    await page.waitForFunction(() => {
      const pcm = new Float32Array(2048);
      window.testMeter?.getFloatTimeDomainData(pcm);
      return pcm.some(value=>Math.abs(value)>0.00001);
    },null,{timeout:8000});
    if (checkLoading) await page.unroute(wasm);
    await page.locator('#fileLoadProgress').waitFor({state:'hidden'});
    if (path === 'tone.sid') {
      const checkSignal = audible => page.waitForFunction(expected => {
        const pcm = new Float32Array(2048);
        window.testMeter.getFloatTimeDomainData(pcm);
        return (Math.max(...pcm)-Math.min(...pcm) > .001) === expected;
      },audible,{timeout:5000});
      await page.locator('#dockMixerTab').click();
      const strip = page.locator('[data-chip="sid'+model+'"]');
      await strip.getByRole('button').click();
      await checkSignal(false);
      await strip.getByRole('button').click();
      await checkSignal(true);
      await page.locator('#dockPlayTab').click();
      const ch1 = page.locator('#monitorToggles [aria-label="SID CH1"]');
      await ch1.click();
      await checkSignal(false);
      const outputTab = page.locator('#dockOutputTab');
      const captureScope = async mode => {
        await page.locator('[data-output-mode="'+mode+'"]').click();
        return page.locator('#outputScope').evaluate(canvas => new Promise(resolve => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(canvas.toDataURL())));
        }));
      };
      await outputTab.click();
      const silentWave = await captureScope('waveform');
      const silentSpectrum = await captureScope('spectrum');
      await page.locator('#dockPlayTab').click();
      assert.equal(await ch1.getAttribute('aria-pressed'),'false');
      await ch1.click();
      await checkSignal(true);
      await outputTab.click();
      assert.notEqual(await captureScope('waveform'),silentWave,'audible SID changes the waveform');
      assert.notEqual(await captureScope('spectrum'),silentSpectrum,'audible SID changes the spectrum');
      await page.locator('#dockEffectTab').click();
      await page.locator('#effectEnabled').click();
      await page.locator('#effectGain').evaluate(input => {input.value = '0'; input.dispatchEvent(new Event('input'));});
      await checkSignal(false);
      await page.locator('#effectEnabled').click();
      await checkSignal(true);
    }
    await page.locator('#dockPlayTab').click();
    await inspectPausedSid();
    await mainPlay.filter({hasText:'Resume'}).click();
    await page.locator('#stopButton').click();
    console.log(model,path,'passed');
  }
  const ntsc = await readFile(new URL('../docs/sid-player/demos/tone.sid',import.meta.url));
  ntsc.writeUInt16BE((ntsc.readUInt16BE(118)&~12)|8,118);
  await page.locator('#fileInput').setInputFiles({name:'ntsc.sid',mimeType:'application/octet-stream',buffer:ntsc});
  await page.locator('#playbackError').filter({hasText:'NTSC'}).waitFor();
  assert(await mainPlay.isDisabled());
  console.log('NTSC rejection passed');
  if (process.argv.length > 3) {
    await page.locator('#fileInput').setInputFiles(process.argv.slice(3));
    if (process.argv.length === 4 && /\.sid$/i.test(process.argv[3])) {
      await page.locator('#detectedChips').filter({hasText:/6581|8580/}).waitFor();
      await mainPlay.click();
      await page.waitForFunction(() => {
        const pcm = new Float32Array(2048);
        window.testMeter?.getFloatTimeDomainData(pcm);
        return Math.max(...pcm)-Math.min(...pcm) > .001;
      },null,{timeout:15000});
      await inspectPausedSid();
      await page.locator('#stopButton').click();
      console.log('Local SID passed:',process.argv[3]);
    } else {
      await playAudible();
      console.log('Local song passed:',await tracks.first().textContent());
    }
  }
} finally {
  await browser?.close();
  server.close();
  await rm(work,{recursive:true,force:true});
}
