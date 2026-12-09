// SPDX-License-Identifier: BSD-3-Clause
// Serve docs/ and pass its origin. Each newPage gets its own browser context.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {loadPlaygroundCassette} from '../docs/playground/playground_cassette.js';
import {YM2608Synth} from '../docs/js/ym2608synth.js';

const origin = process.argv[2] ?? 'http://localhost:8000';
const browser = await chromium.launch({args:['--mute-audio']});
const errors = [];
const payload = Buffer.alloc(8192);
for (let i=0;i<payload.length;i++) payload[i]=[0x17,0x32,0xa6,0xbb][i%4];

function song(opna) {
  const block=Buffer.alloc(15);
  block.set([0x67,0x66,opna?0x81:0x82]);
  block.writeUInt32LE(payload.length+8,3);
  block.writeUInt32LE(payload.length,7);
  const writes=[];
  if (opna) {
    const {adpcm}=new YM2608Synth({transport:{write:(port,r,v)=>writes.push(0x56+port,r,v)}});
    adpcm.setSample({start:0,end:payload.length});
    adpcm.setPlaybackRate(12345);
    adpcm.setVolume(177);
    adpcm.setPan(true,false);
    adpcm.keyOn({repeat:true});
  } else {
    writes.push(0x59,1,50,0x59,9,0x93,0x59,0x21,31,0x59,0,2);
  }
  const bytes=Buffer.concat([Buffer.alloc(256),block,payload,Buffer.from([...writes,...Array(8).fill([0x61,0x44,0xac]).flat(),0x66])]);
  bytes.write('Vgm ');
  for (const [offset,value] of [[4,bytes.length-4],[8,0x171],[0x18,8*44100],[0x34,256-0x34],[opna?0x48:0x4c,8000000]]) bytes.writeUInt32LE(value,offset);
  return bytes;
}

async function session(opna) {
  const page=await browser.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    window.meters=[];
    const connect=AudioNode.prototype.connect;
    AudioNode.prototype.connect=function(destination,...args){
      if(destination===this.context.destination){
        const analyser=this.context.createAnalyser();
        connect.call(this,analyser);
        window.meters.push(analyser);
      }
      return connect.call(this,destination,...args);
    };
  });
  await page.goto(new URL('/synth-fm'+(opna?'2608':'2610')+'/index.html',origin).href);
  return page;
}

async function exportCassette(page,opna) {
  await page.locator('#synthMenu summary').first().click();
  const ready=page.waitForEvent('download');
  await page.locator(opna?'#opnaProjectExportButton':'#fm2610ExportCassette').click();
  const chunks=[];
  for await (const chunk of await (await ready).createReadStream()) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function recallPausedSample(page, path) {
  if (await page.locator('#opnaFilesPanel').isVisible()) await page.locator('#opnaFilesToggle').click();
  const picker = page.getByLabel('Saved samples');
  await picker.focus();
  await picker.selectOption('/'+path);
  await page.waitForFunction(() => document.querySelector('#opnaFilesStatus').textContent.includes('ADPCM-B sample loaded'));
  assert(await page.locator('#opnaFilesPanel').isHidden());
  assert.equal(await picker.evaluate(el => el === document.activeElement), false);
  for (const [setting,expected] of Object.entries({rootNote:'60',volume:'177',left:'ON',right:'OFF',repeat:'ON'})) {
    assert.equal(await page.locator('[data-control="adpcm.'+setting+'"] .param-value').textContent(), expected);
  }
  const key = await page.locator('button.key').filter({has:page.getByText('C4',{exact:true})}).first().getAttribute('data-key');
  const rate = Number(await page.locator('[data-control="adpcm.sampleRate"] .param-value').textContent());
  for (const multiplier of [1,2]) {
    if (multiplier === 2) await page.locator('#octaveUp').click();
    await page.keyboard.down(key);
    await page.waitForFunction(expected => {
      const match = /Playback ([0-9,]+) Hz/.exec(document.querySelector('#channelReadout').textContent);
      return match && Math.abs(Number(match[1].replaceAll(',','')) - expected) <= 2;
    }, rate * multiplier);
    await page.waitForFunction(() => meters.some(meter => {
      const data = new Float32Array(meter.fftSize);
      meter.getFloatTimeDomainData(data);
      return Math.max(...data)-Math.min(...data)>0.001;
    }));
    await page.keyboard.up(key);
  }
}

async function verify(opna) {
  const fileName=opna?'ADPCM-B 0000.opna-adpcm-b.zip':'Captured.adpcm-a-pad.zip';
  const path=(opna?'presets/':'samples/')+fileName;
  const fileSelector='button[data-file-path="/'+path+'"]';
  const filesInput=opna?'#opnaFilesInput':'#filesPanel input[type=file]';
  const source=await session(opna);
  await source.locator(opna?'#songFileInput':'#vgmInput').setInputFiles({name:'capture.vgm',mimeType:'application/octet-stream',buffer:song(opna)});
  await source.locator('#songPlay').click();
  await source.waitForFunction(()=>Number(document.querySelector('#songSeek').value)>.1);
  await source.locator('#songPause').click();
  await source.locator(opna?'#tab-adpcm':'#adpcmATab').click();
  if (opna) await source.locator('#saveAdpcmSample').click();
  else {
    await source.locator('#adpcmAPanel').getByRole('button',{name:'A2',exact:true}).first().click();
    await source.locator('#adpcmAPanel').getByRole('button',{name:'Save CH…'}).click();
    await source.locator('#fm2610FileName').fill('Captured');
    await source.getByRole('button',{name:'OK',exact:true}).click();
  }
  await source.locator(fileSelector).waitFor({state:'attached'});
  if (opna) await recallPausedSample(source,path);
  const original=await loadPlaygroundCassette(await exportCassette(source,opna));
  const sample=original.files.get(path);
  const inner=await loadPlaygroundCassette(sample);
  assert.deepEqual(Buffer.from(inner.files.get(opna?'sample.adpcm-b':'sample.adpcm-a')),payload);
  await source.close();

  const author=await session(opna);
  await author.locator(filesInput).setInputFiles({name:fileName,mimeType:'application/zip',buffer:Buffer.from(sample)});
  await author.locator(fileSelector).waitFor({state:'attached'});
  const cassette=await exportCassette(author,opna);
  const clean=await loadPlaygroundCassette(cassette);
  assert.deepEqual(clean.files.get(path),sample);
  assert(![...clean.files.keys()].some(path=>/\.(vgm|vgz|s98)$/i.test(path)));
  await author.close();

  const player=await session(opna);
  if (!opna) player.once('dialog',dialog=>dialog.accept());
  await player.locator(opna?'#opnaProjectFileInput':filesInput).setInputFiles({name:'clean.cassette.zip',mimeType:'application/zip',buffer:cassette});
  await player.locator(fileSelector).waitFor({state:'attached'});
  if (opna) {
    await player.locator('#opnaPresetSelect').selectOption('/'+path);
    for (const [key,value] of [['volume','177'],['left','ON'],['right','OFF'],['repeat','ON']]) {
      await player.waitForFunction(([key,value])=>document.querySelector('[data-control="adpcm.'+key+'"] .param-value')?.textContent===value,[key,value]);
    }
    await player.keyboard.down('a');
  } else {
    await player.locator('#adpcmATab').click();
    await player.locator('#adpcmAPanel').getByRole('button',{name:'A5',exact:true}).first().click();
    if (await player.locator('#filesPanel').isVisible()) await player.locator('#filesToggle').click();
    const picker = player.getByLabel('Saved pads');
    await picker.focus();
    await picker.selectOption('/'+path);
    const group=player.getByRole('group',{name:'ADPCM-A sample settings'});
    await player.waitForFunction(()=>document.querySelector('#adpcmAPanel [aria-label="ADPCM-A sample settings"] input[type=range]')?.value==='19');
    assert(await group.getByLabel('Pan left').isChecked());
    assert(!await group.getByLabel('Pan right').isChecked());
    assert.equal(await player.locator('#adpcmAPanel').getByRole('button',{name:'A5',exact:true}).first().getAttribute('aria-pressed'),'true');
    assert.equal(await picker.evaluate(node => node === document.activeElement),false);
    await player.keyboard.down('k');
  }
  await player.waitForFunction(()=>meters.some(meter=>{
    const data=new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(data);
    return Math.max(...data)-Math.min(...data)>0.001;
  }),null,{timeout:3000});
  if (opna) await player.keyboard.up('a');
  else await player.keyboard.up('k');
  await player.close();
  console.log((opna?'YM2608 ADPCM-B keyboard':'YM2610 ADPCM-A pad A5')+' produced PCM from the sample-only cassette.');
}
try {
  await verify(true);
  await verify(false);
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
