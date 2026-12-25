// SPDX-License-Identifier: BSD-3-Clause
// Only the test server exposes the project and live channel readback.
const { chromium, webkit } = require('playwright'),
  fs = require('node:fs'),
  http = require('node:http'),
  assert = require('node:assert/strict');
const server = http.createServer((req, res) => {
  const path = 'docs' + req.url.split('?')[0];
  if (path.includes('..') || !fs.existsSync(path) || !fs.statSync(path).isFile()) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.setHeader(
    'Content-Type',
    {
      js: 'application/javascript',
      html: 'text/html',
      css: 'text/css',
      wasm: 'application/wasm',
    }[path.split('.').pop()] || 'application/octet-stream',
  );
  res.write(fs.readFileSync(path));
  if (path === 'docs/synth/synth.js')
    res.write(
      '\nwindow.probe={project:synthProject,files:synthFiles,active:()=>songTargetState.target,read:()=>fmEdits?.read(),local:()=>getLocalChannelState().snapshots,code:codeControls};',
    );
  if (path === 'docs/synth-huc6280/synth.js')
    res.write(
      '\nwindow.probe={project:codeHost.project,files:codeHost.files,active:()=>channelTarget,read:()=>displayedPreset,code:codeHost.controls};',
    );
  res.end();
});
server.listen(0, '127.0.0.1', async () => {
  let b;
  try {
    b = await (process.argv[2] === 'webkit' ? webkit : chromium).launch({
      args: process.argv[2] === 'webkit' ? [] : ['--mute-audio'],
    });
    for (const h of [false, true]) {
      const page = await b.newPage();
      page.setDefaultTimeout(4500);
      const q = (s) => page.locator(s);
      await page.addInitScript(() => {
        const connect = AudioNode.prototype.connect;
        AudioNode.prototype.connect = function (dest, ...args) {
          if (dest instanceof AudioDestinationNode) {
            const sink = dest.context.createGain();
            sink.gain.value = 0;
            connect.call(sink, dest);
            dest = sink;
          }
          return connect.call(this, dest, ...args);
        };
      });
      const errors = [];
      await page.route('https://**', (route) => route.abort());
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(
        'http://127.0.0.1:' + server.address().port + '/synth' + (h ? '-huc6280' : '') + '/index.html',
      );
      await page.waitForFunction(() => window.probe);
      await page.evaluate(() => probe.files.ready);
      const chip = h ? 'huc6280' : 'fm',
        preset = h ? '#hucPresetSelect' : '#presetSelect',
        channel = h ? '#hucChannel2Tab' : '[data-synth-channel-target="1"]',
        auto = h ? '#hucChannelAutoTab' : '[data-synth-channel-target="synth"]',
        file = '/presets/ch2.' + chip + '.json',
        path = '/presets/source.' + chip + '.json';
      const log = async () =>
        console.log(
          await page.evaluate(() => [
            probe.active(),
            probe.project.selectedPath,
            document.querySelector('#audioStatus,#status').textContent,
            probe.project.fs
              .list()
              .map((f) => f.path)
              .filter((p) => p.startsWith('/presets/'))
              .slice(0, 6),
            probe.read()?.volume ?? probe.read()?.channels?.[1]?.preset.algorithm,
          ]),
        );
      try {
        await page.evaluate(
          async ({ h, path }) => {
            if (h) {
              const { createDefaultPreset } = await import('/synth-huc6280/preset.js');
              probe.project.importFiles([
                {
                  path,
                  type: 'text',
                  data: JSON.stringify({
                    ...createDefaultPreset(),
                    volume: 13,
                  }),
                },
              ]);
            } else {
              await probe.files.selectPreset('sine');
              const stored = probe.project.readTone('/presets/auto.fm.json');
              probe.project.writeTone(path, {
                ...stored.preset,
                algorithm: 3,
              });
            }
            probe.files.setVisible(true);
          },
          { h, path },
        );
        await q('#synthWorkspaceCodeButton').click();
        await q(h ? '#huc6280ChipTab' : '#synthChipTabYm2612').click();
        await q(channel).click();
        const source = await page.evaluate((p) => probe.project.fs.get(p).data, path);
        const pick = async () => {
          const val = await q(preset).evaluate(
            (s, path) =>
              Array.from(s.options).find((o) => o.title === path || o.value === 'vfs:' + path)?.value,
            path,
          );
          if (!val) throw Error('Missing preset ' + (await q(preset).innerText()));
          await q(preset).selectOption(val);
        };
        await pick();
        await page.waitForFunction((f) => probe.project.fs.has(f), file);
        const waitForSound = (value) =>
          page.waitForFunction(
            (v) => (probe.read()?.volume ?? probe.read()?.channels?.[1]?.preset.algorithm) === v,
            value,
          );
        await waitForSound(h ? 13 : 3);
        assert.equal(await q(preset).inputValue(), h ? file : 'vfs:' + file);
        assert.equal(await page.evaluate(() => String(probe.active())), '1');
        assert.equal(await page.evaluate((p) => probe.project.fs.get(p).data, path), source);
        await q('#synthInputCodeTab').click();
        await q('[data-file-path="' + file + '"]').click();
        await page.waitForFunction((f) => probe.code.activePath === f, file);
        assert(await q('#synthCodeRunButton').isDisabled());
        assert.equal(await page.evaluate(() => String(probe.active())), '1');
        await q(h ? '#huc6280ChipTab' : '#synthChipTabYm2612').click();
        await q('[data-file-path="' + path + '"]').click();
        await page.waitForFunction(() => probe.active() === 'synth');
        await pick();
        await page.waitForFunction((f) => probe.project.fs.has(f), '/presets/auto.' + chip + '.json');
        await q(channel).click();
        assert.equal(await q(preset).inputValue(), h ? file : 'vfs:' + file);
        await q('#synthInputCodeTab').click();
        await q('[data-file-path="' + path + '"]').click();
        await page.waitForFunction((p) => probe.code.activePath === p, path);
        await page.waitForFunction(() =>
          window.monaco?.editor?.getEditors().some((editor) => editor.getModel()?.getLanguageId() === 'json'),
        );
        const updated = await page.evaluate((h) => {
          const editor = monaco.editor.getEditors().find((e) => e.getModel()?.getLanguageId() === 'json');
          const data = JSON.parse(editor.getValue());
          if (h) data.volume = 8;
          else data.algorithm = 5;
          editor.setValue(JSON.stringify(data));
          return data;
        }, h);
        await page.evaluate(() => probe.code.flush());
        assert.deepEqual(
          await page.evaluate((p) => JSON.parse(probe.project.savedFs.get(p).data), path),
          updated,
        );
        assert.equal(await page.evaluate(() => String(probe.active())), '1');
        await q(h ? '#huc6280ChipTab' : '#synthChipTabYm2612').click();
        await page.evaluate(() => probe.files.setAutoApply(false));
        const read = async (saved) =>
          page.evaluate(
            ({ file, saved, h }) => {
              const data = JSON.parse(probe.project[saved ? 'savedFs' : 'fs'].get(file).data);
              return h ? data.volume : data.algorithm;
            },
            { file, saved, h },
          );
        const before = h ? 13 : 3,
          after = h ? 8 : 5;
        await pick();
        await page.waitForFunction((f) => probe.project.isFileModified(f), file);
        assert.equal(await read(false), after);
        assert.equal(await read(true), before);
        await page.evaluate(() => probe.files.discardCurrent());
        assert.equal(await read(false), before);
        await pick();
        await page.waitForFunction((f) => probe.project.isFileModified(f), file);
        await page.evaluate(() => probe.files.saveCurrent());
        assert.equal(await read(true), after);
        await waitForSound(after);
        assert.deepEqual(errors, []);
        assert.equal(
          await page.evaluate(() => probe.read()?.volume ?? probe.read()?.channels?.[1]?.preset.algorithm),
          after,
        );
        if (!h) await checkExtraTargets(page);
        assert.deepEqual(errors, []);
        console.log('PASS ' + chip);
      } catch (e) {
        await log();
        console.error(e.stack.slice(0, 480));
        process.exitCode = 1;
      }
      await page.close();
    }
  } finally {
    await b?.close();
    server.close();
  }
});

async function checkExtraTargets(page) {
  const q = (s) => page.locator(s);
  const target = (id) => q('[data-synth-channel-target="' + id + '"]').click();
  await page.evaluate(async () => {
    await probe.files.setAutoApply(true);
    const { createPsgPreset } = await import('/synth/synth_psg_preset.js');
    probe.project.writeTone('/presets/lead.psg.json', createPsgPreset({ attenuation: 4 }));
    probe.project.writeTone(
      '/presets/hat.psg.json',
      createPsgPreset({ source: 'noise', attenuation: 8, noiseRate: 'tone3', tone3Period: 332 }),
    );
    probe.files.refresh();
  });
  const pick = async (kind, id, name) => {
    const file = '/presets/' + name + '.' + kind.toLowerCase() + '.json';
    const menu = q('#synth' + kind + 'PresetSelect');
    await menu.selectOption(id);
    await page.waitForFunction((p) => probe.project.fs.has(p), file);
    await page.waitForFunction(
      ([selector, f]) => document.querySelector(selector).value === 'vfs:' + f,
      ['#synth' + kind + 'PresetSelect', file],
    );
    return file;
  };
  await q('#synthChipTabPsg').click();
  await target('synth');
  await pick('Psg', 'vfs:/presets/lead.psg.json', 'auto');
  for (let i = 0; i < 3; i++) {
    await target('psg:' + i);
    await pick('Psg', 'vfs:/presets/lead.psg.json', 'tone' + (i + 1));
    await page.waitForFunction((ch) => probe.local().psg?.channels[ch].selectedAttenuation === 4, i);
  }
  await q('[data-psg-attenuation-step="1"]').click();
  await page.waitForFunction(
    () => probe.project.readTone('/presets/tone3.psg.json').preset.settings.attenuation === 5,
  );
  assert.equal(
    await page.evaluate(() => probe.project.readTone('/presets/lead.psg.json').preset.settings.attenuation),
    4,
  );
  await target('psg:3');
  assert.equal(await q('#synthPsgPresetSelect option[value="psg-default"]').isDisabled(), true);
  await pick('Psg', 'vfs:/presets/hat.psg.json', 'noise');
  await page.waitForFunction(() => probe.local().psg?.channels[2].period === 332);
  assert.equal(await page.evaluate(() => probe.local().psg.channels[2].selectedAttenuation), 5);
  await q('#synthChipTabPcm').click();
  await target('synth');
  await pick('Pcm', 'pcm-sine', 'auto');
  await target('pcm:0');
  await pick('Pcm', 'pcm-triangle', 'ch1');
  await page.waitForFunction(() => probe.local().pcm?.channels[0].start > 0);
  const read = () =>
    page.evaluate(() => {
      const { channels, ram } = probe.local().pcm;
      const start = channels[0].start;
      return [start, ram.slice(start, start + 256), ram.slice(0, 256)];
    });
  const initial = await read();
  await target('pcm:7');
  await pick('Pcm', 'pcm-square', 'ch8');
  await page.waitForFunction(() => probe.local().pcm.channels[7].start > 0);
  assert.deepEqual(await read(), initial);
  assert.notEqual(await page.evaluate(() => probe.local().pcm.channels[7].start), initial[0]);
  await page.evaluate(() => probe.files.setAutoApply(false));
  await q('#synthPcmPresetSelect').selectOption('pcm-saw');
  await page.waitForFunction(() => probe.project.isFileModified('/presets/ch8.pcm.json'));
  const sample = (saved) =>
    page.evaluate(
      (saved) =>
        probe.project.readTone('/presets/ch8.pcm.json', saved ? { version: 'saved' } : {}).preset.sample.data,
      saved,
    );
  assert.notEqual(await sample(true), await sample(false));
  await page.evaluate(() => probe.files.discardCurrent());
  assert.equal(await sample(true), await sample(false));
  await q('#synthPcmPresetSelect').selectOption('pcm-saw');
  await page.waitForFunction(() => probe.project.isFileModified('/presets/ch8.pcm.json'));
  await page.evaluate(() => probe.files.saveCurrent());
  assert.equal(await sample(true), await sample(false));
  await target('pcm:0');
  await page.waitForFunction(() => probe.active() === 'pcm:0');
  assert.deepEqual(await read(), initial);
}
