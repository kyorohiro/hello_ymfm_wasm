// SPDX-License-Identifier: BSD-3-Clause
// Pass the root index.html URLs of the two extracted playable ZIPs, FM2608 first.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {loadPlaygroundCassette} from '../docs/playground/playground_cassette.js';

const urls = process.argv.slice(2);
assert.equal(urls.length, 2, 'Pass the FM2608 and FM2610 Web ZIP URLs.');
const browser = await chromium.launch({args:['--mute-audio']});

async function download(page, opna) {
  await page.locator('#synthMenu summary').first().click();
  const pending = page.waitForEvent('download');
  await page.locator(opna ? '#opnaProjectExportButton' : '#fm2610ExportCassette').click();
  return readFile(await (await pending).path());
}

async function check(url, opna) {
  const errors = [];
  async function fresh() {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.meters = [];
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function(destination,...args) {
        if (destination === this.context.destination) {
          const meter = this.context.createAnalyser();
          connect.call(this,meter);
          meters.push(meter);
        }
        return connect.call(this,destination,...args);
      };
    });
    await page.goto(url);
    return page;
  }
  const author = await fresh();
  const cases = [];
  async function save(tab, label, button, key, {channel, name} = {}) {
    await author.locator(tab).click();
    if (channel) await author.locator(channel).click();
    const picker = author.getByLabel(label);
    const paths = () => picker.locator('option').evaluateAll(items => items.map(item=>item.value));
    const before = new Set(await paths());
    await button.click();
    if (name) {
      await author.locator('#fm2610FileName').fill(name);
      await author.getByRole('button',{name:'OK',exact:true}).click();
    }
    await author.waitForFunction(({select,seen}) => [...select.options].some(item =>
      item.value && !seen.includes(item.value)), {select:await picker.elementHandle(),seen:[...before]});
    const path = (await paths()).find(path=>path && !before.has(path));
    cases.push({tab,label,key,channel,path});
  }
  const fm = opna?'#tab-fm':'#fmTab';
  await save(fm,'Saved FM presets',author.locator('#saveFmChannel'),'a',
    {channel:(opna?'#channelTabs':'#fmChannels')+' [data-channel="1"]'});
  await save(opna?'#tab-ssg':'#ssgTab','Saved SSG presets',author.locator('#saveSsgChannel'),'a',
    {channel:(opna?'#channelTabs':'#ssgChannels')+' [data-channel="1"]'});
  if (opna) {
    await save('#tab-rhythm','Saved drum settings',author.locator('#saveRhythmChannel'),'a',
      {channel:'#channelTabs [data-channel="1"]'});
    await save('#tab-adpcm','Saved samples',author.locator('#saveAdpcmSample'),'a');
  } else {
    const drums = author.locator('#adpcmAPanel');
    await save('#adpcmATab','Saved pads',drums.getByRole('button',{name:'Save CH…'}),'f',{name:'Stage hit'});
    await save('#adpcmATab','Saved kits',drums.getByRole('button',{name:'Save Kit…'}),'f',{name:'Stage kit'});
    await save('#adpcmBTab','Saved samples',author.locator('#adpcmBPanel').getByRole('button',{name:'Save sample…'}),'a',{name:'Stage pluck'});
  }
  const zip = await download(author,opna);
  const original = await loadPlaygroundCassette(zip);
  await author.close();

  const player = await fresh();
  if (!opna) player.once('dialog', d=>d.accept());
  await player.locator(opna?'#opnaProjectFileInput':'#filesPanel input[type=file]').setInputFiles({
    name:'saved.cassette.zip',mimeType:'application/zip',buffer:zip,
  });
  const files = player.locator(opna?'#opnaFilesPanel':'#filesPanel');
  await files.locator('[data-file-path="'+cases.at(-1).path+'"]').waitFor({state:'attached'});
  if (await files.isVisible()) await player.locator(opna?'#opnaFilesToggle':'#filesToggle').click();
  // Loading a pad edits the active kit, so compare the restored files before audition.
  const reexport = await loadPlaygroundCassette(await download(player,opna));
  for (const {path} of cases) {
    const entry = path.slice(1);
    assert(original.files.has(entry),entry);
    assert.deepEqual(reexport.files.get(entry),original.files.get(entry),entry);
  }
  const hasSignal = expected => expected === window.meters.some(meter => {
    const data = new Float32Array(meter.fftSize);
    meter.getFloatTimeDomainData(data);
    return Math.max(...data)-Math.min(...data)>.001;
  });
  for (const {tab,label,key,channel,path} of cases) {
    await player.locator(tab).click();
    if (channel) await player.locator(channel).click();
    const picker = player.getByLabel(label);
    await picker.selectOption(path);
    await player.waitForFunction(el=>!el.disabled,await picker.elementHandle());
    assert(await files.isHidden());
    await player.waitForFunction(hasSignal,false,{polling:20});
    await player.keyboard.down(key);
    await player.waitForFunction(hasSignal,true,{timeout:3000,polling:10});
    await player.keyboard.up(key);
    console.log('Playable ZIP',opna?'FM2608':'FM2610',label,path);
  }
  assert.deepEqual(errors,[]);
  await player.close();
}
try {
  await check(urls[0],true);
  await check(urls[1],false);
} finally { await browser.close(); }
