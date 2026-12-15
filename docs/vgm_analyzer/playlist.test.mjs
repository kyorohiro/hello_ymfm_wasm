import {associateMdxBanks} from './mdx_import.js';
import {readNsfHeader} from './nsf/driver.js';
import {hesPlaylistRow,expandHesPlaylist,readHesPlaylists} from './hes/subtunes.js';
import {processWithHesFade} from './hes/fade.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {connectDesktop} from './desktop_interface.js';

const source = readFileSync(new URL('./vgm_analyzer.js', import.meta.url), 'utf8');
function setup(load = async () => true, desktopHost = {}) {
  const calls = [];
  const element = () => ({
    parentElement:{}, children: [], attributes: {}, listeners: {},
    appendChild(child) { this.children.push(child); },
    replaceChildren() { this.children = []; },
    setAttribute(key, value) { this.attributes[key] = value; },
    addEventListener(type, fn) { this.listeners[type] = fn; },
  });
  const list = element();
  const input = element();
  const context = vm.createContext({
    connectDesktop: options => connectDesktop(options, desktopHost),
    associateMdxBanks,readNsfHeader,hesPlaylistRow,expandHesPlaylist,readHesPlaylists,console, performance, songPlayer:null, playlistList: list, playlistSummary: element(), fileInput: input,
    playlistLoopCheckbox: Object.assign(element(), { checked: false }), playlistLoopControl: element(),
    playlistPrevButton: element(), playlistNextButton: element(), wavExportBusy: false,
    document: { createElement: element, getElementById: element }, currentBuffer: null, spcView:{active:false},
    player: { pause() {} }, timelineSeekController: null,
    stopActiveStream() {}, setStatus: text => calls.push(['status', text]),
    loadRomFile: (file, load) => load(file),
    handleYmf278bRomFile: async file => calls.push(['wave-rom', file.name]),
    handleYm2608RomFile: async file => calls.push(['rom', file.name]),
    handleFile: async file => {
      calls.push(['load', file.name]);
      context.currentBuffer = await load(file) ? file : null;
    },
    playCurrentVgm: async () => calls.push(['play', context.currentBuffer.name]),
  });
  vm.runInContext(source.slice(source.indexOf('// Playlist operations'), source.indexOf('let fileDragDepth')), context);
  return {
    context, calls, list, input,
    add: names => context.importPlaylistFiles(names.map(name => ({ name }))),
    settle: () => vm.runInContext('fileLoadQueue', context),
  };
}

test('music selections replace the playlist and load their first track', async () => {
  const p = setup();
  await p.add(['first.vgm', 'second.VGZ', 'third.s98']);
  assert.deepEqual(p.calls, [['load', 'first.vgm']]);
  assert.deepEqual(p.list.children.map(row => row.children[0].textContent), ['first.vgm', 'second.VGZ', 'third.s98']);
  await p.add(['fourth.vgm']);
  assert.equal(p.list.children.length, 1);
  assert.deepEqual(p.list.children.map(row => row.children[0].textContent), ['fourth.vgm']);
  assert.deepEqual(p.calls, [['load', 'first.vgm'], ['load', 'fourth.vgm']]);
});

test('DS tracks share their library and only playable files appear in the playlist', async () => {
  const p = setup();
  await p.add(['B.mini2SF', 'shared.2sflib', 'A.2sf']);
  assert.deepEqual(p.list.children.map(row => row.children[0].textContent), ['A.2sf', 'B.mini2SF']);
  assert.deepEqual(p.calls, [['load', 'A.2sf']]);
  await p.add(['shared.2sflib']);
  assert.match(p.calls.at(-1)[1], /Choose a song together with its library/);
});

test('BIN is loaded as ROM, not listed; unsupported ROM extension is rejected', async () => {
  const p = setup();
  await p.add(['ym2608_adpcm_rom.BIN', 'unsupported.rom', 'first.vgm']);
  assert.deepEqual(p.calls.slice(0, 2), [['rom', 'ym2608_adpcm_rom.BIN'], ['load', 'first.vgm']]);
  assert.match(p.calls[2][1], /Unsupported files: unsupported\.rom/);
  assert.equal(p.list.children.length, 1);
});

test('track completion advances in order and stops at the end', async () => {
  const p = setup();
  await p.add(['first.vgm', 'second.vgm', 'third.vgm']);
  await p.context.advancePlaylist();
  await p.context.advancePlaylist();
  await p.context.advancePlaylist();
  assert.deepEqual(p.calls, [['load', 'first.vgm'], ['load', 'second.vgm'], ['play', 'second.vgm'], ['load', 'third.vgm'], ['play', 'third.vgm']]);
  assert.equal(p.list.children[2].children[0].attributes['aria-current'], 'true');
});

test('Prev and Next play adjacent tracks, respect boundaries and follow playlist loop', async () => {
  const p = setup();
  const {playlistPrevButton: prev, playlistNextButton: next, playlistLoopCheckbox: loop} = p.context;
  assert.equal(prev.disabled, true);
  assert.equal(next.disabled, true);
  await p.add(['first.vgm', 'second.vgm', 'third.vgm']);
  assert.equal(prev.disabled, true);
  assert.equal(next.disabled, false);
  next.listeners.click();
  await p.settle();
  assert.deepEqual(p.calls.slice(-2), [['load', 'second.vgm'], ['play', 'second.vgm']]);
  prev.listeners.click();
  await p.settle();
  assert.deepEqual(p.calls.slice(-2), [['load', 'first.vgm'], ['play', 'first.vgm']]);
  loop.checked = true;
  loop.listeners.change();
  assert.equal(prev.disabled, false);
  prev.listeners.click();
  await p.settle();
  assert.deepEqual(p.calls.slice(-2), [['load', 'third.vgm'], ['play', 'third.vgm']]);
  next.listeners.click();
  await p.settle();
  assert.deepEqual(p.calls.slice(-2), [['load', 'first.vgm'], ['play', 'first.vgm']]);
  loop.checked = false;
  await p.context.selectPlaylistTrack(2, false);
  assert.equal(next.disabled, true);
  p.context.wavExportBusy = true;
  p.context.updatePlaylistNavigation();
  assert.equal(prev.disabled, true);
  const count = p.calls.length;
  prev.listeners.click();
  await p.settle();
  assert.equal(p.calls.length, count);
  await p.add(['single.vgm']);
  p.context.wavExportBusy = false;
  loop.checked = true;
  loop.listeners.change();
  assert.equal(prev.disabled, true);
  assert.equal(next.disabled, true);
});

test('clicking a track selects and plays it; newer selections supersede queued selections', async () => {
  const p = setup();
  await p.add(['first.vgm', 'second.vgm', 'third.vgm']);
  p.list.children[1].children[0].listeners.click();
  p.list.children[2].children[0].listeners.click();
  await p.settle();
  assert.deepEqual(p.calls, [['load', 'first.vgm'], ['load', 'third.vgm'], ['play', 'third.vgm']]);
});

test('stopping during a track read cancels automatic playback', async () => {
  let release;
  const p = setup(file => file.name === 'second.vgm' ? new Promise(resolve => { release = resolve; }) : true);
  await p.add(['first.vgm', 'second.vgm']);
  const next = p.context.advancePlaylist();
  await Promise.resolve();
  vm.runInContext('playlistRevision += 1', p.context);
  release(true);
  await next;
  assert.deepEqual(p.calls, [['load', 'first.vgm'], ['load', 'second.vgm']]);
});

test('invalid music does not replay the preceding track', async () => {
  const p = setup(file => file.name !== 'second-broken.vgm');
  await p.add(['first.vgm', 'second-broken.vgm']);
  await p.context.advancePlaylist();
  assert.deepEqual(p.calls, [['load', 'first.vgm'], ['load', 'second-broken.vgm']]);
});

test('file picker imports all selected music files and allows selecting them again', async () => {
  const p = setup();
  const target = { files: [{ name: 'first.vgm' }, { name: 'second.vgm' }], value: 'selection' };
  p.input.listeners.change({ target });
  await p.settle();
  assert.equal(target.value, '');
  assert.equal(p.list.children.length, 2);
});

for (const mode of ['worklet', 'script']) {
  test(`${mode} stream completion plays the next playlist track`, async () => {
    const p = setup();
    await p.add(['first.vgm', 'second.vgm']);
    const node = { port: {}, connect() {}, disconnect() {} };
    Object.assign(p.context, {
      processWithHesFade, lastParseInfo:null,
      playbackFade: {checked: true}, setTimeout: fn => fn(),
      audioContext: { sampleRate: 44100, audioWorklet: {}, destination: {}, createScriptProcessor: () => node },
      AudioWorkletNode: function () { return node; }, workletModuleReady: true,
      activeStream: null, workletQueueMultiplier: 2, resetTimelineToStart() {}, requestPlaybackUiRender() {},
      currentStatusSuffix: () => '', scheduleWorkletPump() {}, pumpWorkletChunks() {},
      applyAnalyzerMuteToBuffer() {}, rewireAudioGraph() {},
      player: { pause() {}, isPaused: () => false, process() {}, stats: () => ({ playing: false, paused: false, queuedFrames: 0 }) },
    });
    const start = source.indexOf('async function startWorkletStream(');
    const end = source.indexOf('async function handleFile(', start);
    vm.runInContext(source.slice(start, end), p.context);
    if (mode === 'worklet') {
      await p.context.startWorkletStream(44100);
      node.port.onmessage({ data: { ended: true, queuedFrames: 0, queueRevision: 0 } });
    } else {
      p.context.startScriptProcessorStream();
      node.onaudioprocess({ outputBuffer: { getChannelData: () => new Float32Array(2048) } });
    }
    await p.settle();
    assert.deepEqual(p.calls.filter(([type]) => type !== 'status'), [['load', 'first.vgm'], ['load', 'second.vgm'], ['play', 'second.vgm']]);
  });
}

test('numeric filename segments ignore zero padding and sort before larger numbers', async () => {
  const p = setup();
  await p.add(['10.vgm', '02.vgm', '001.vgm', '1.vgm', 'Track 10.s98', 'Track 2.s98']);
  assert.deepEqual(p.list.children.map(row => row.children[0].textContent), ['001.vgm', '1.vgm', '02.vgm', '10.vgm', 'Track 2.s98', 'Track 10.s98']);
  assert.deepEqual(p.calls, [['load', '001.vgm']]);
});

test('replacement starts with the new first track and advances within the new selection', async () => {
  const p = setup();
  await p.add(['02.vgm', '10.vgm']);
  await p.add(['1.vgm', '03.vgm']);
  assert.equal(p.list.children[0].children[0].attributes['aria-current'], 'true');
  assert.deepEqual(p.calls, [['load', '02.vgm'], ['load', '1.vgm']]);
  await p.context.advancePlaylist();
  assert.deepEqual(p.calls.slice(2), [['load', '03.vgm'], ['play', '03.vgm']]);
});

test('replacement cancels a queued selection from the previous playlist', async () => {
  const p = setup();
  await p.add(['02.vgm', '10.vgm']);
  const selecting = p.context.selectPlaylistTrack(1, true);
  const importing = p.add(['1.vgm']);
  await Promise.all([importing, selecting]);
  assert.deepEqual(p.calls, [['load', '02.vgm'], ['load', '1.vgm']]);
});

test('playlist loop is initially off and shown only with multiple music tracks', async () => {
  const p = setup();
  assert.equal(p.context.playlistLoopCheckbox.checked, false);
  assert.equal(p.context.playlistLoopControl.hidden, true);
  await p.add(['first.vgm', 'ym2608_adpcm_rom.bin']);
  assert.equal(p.context.playlistLoopControl.hidden, true);
  await p.add(['second.vgm', 'third.vgm']);
  assert.equal(p.context.playlistLoopControl.hidden, false);
  const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html.match(/<input id="playlistLoopCheckbox"[^>]*>/)[0], /\bchecked\b/);
});

test('playlist loop returns to the first track and switching it off restores final stop', async () => {
  const p = setup();
  await p.add(['02.vgm', '001.vgm']);
  p.context.playlistLoopCheckbox.checked = true;
  await p.context.advancePlaylist();
  await p.context.advancePlaylist();
  assert.deepEqual(p.calls, [['load', '001.vgm'], ['load', '02.vgm'], ['play', '02.vgm'], ['load', '001.vgm'], ['play', '001.vgm']]);
  p.context.playlistLoopCheckbox.checked = false;
  await p.context.advancePlaylist();
  const callCount = p.calls.length;
  await p.context.advancePlaylist();
  assert.equal(p.calls.length, callCount);
});


test('ROM-only import and cancelled file picker preserve the music playlist', async () => {
  const p = setup();
  await p.add(['song.vgm']);
  await p.add(['rhythm.bin']);
  await p.add([]);
  assert.deepEqual(p.list.children.map(row => row.children[0].textContent), ['song.vgm']);
  assert.deepEqual(p.calls, [['load', 'song.vgm'], ['rom', 'rhythm.bin']]);
});

 test('YRW801 imports before tracks and ROM-only imports preserve the playlist', async () => {
  const p = setup();
  await p.add(['first.vgm', 'YRW801.ROM']);
  assert.deepEqual(p.calls, [['wave-rom', 'YRW801.ROM'], ['load', 'first.vgm']]);
  await p.add(['yrw801.bin']);
  assert.deepEqual(p.calls.at(-1), ['wave-rom', 'yrw801.bin']);
  assert.equal(p.list.children.length, 1);
 });


test('desktop collections use the existing playlist and read tracks on demand', async () => {
  let receiver;
  const reads = [];
  const host = {__tetoricaDesktop: {version: 1, available: true, connect(handler) {
    receiver = handler;
    return () => {};
  }}};
  const s = setup(async file => { await file.arrayBuffer(); return true; }, host);
  await receiver(['10.vgm', '02.vgm'].map(name => ({
    name,
    arrayBuffer: async () => { reads.push(name); return new ArrayBuffer(4); },
  })));
  assert.deepEqual(reads, ['02.vgm']);
  await s.context.selectPlaylistTrack(1, false);
  assert.deepEqual(reads, ['02.vgm', '10.vgm']);
});

test('large playlist paginates and a filename search plays the matching track', async () => {
  const p = setup();
  await p.add(Array.from({length:301},(_,i)=>'Track '+i+'.sid'));
  assert.equal(p.list.children.length,100);
  const query = vm.runInContext('playlistSearch',p.context);
  query.value = 'track 298';
  query.oninput();
  assert.equal(p.list.children.length,1);
  p.list.children[0].children[0].listeners.click();
  await p.settle();
  assert.deepEqual(p.calls.at(-1),['play','Track 298.sid']);
  await p.add(['second.sid']);
  assert.equal(query.value,'');
  assert.equal(p.list.children.length,1);
});

test('HES exposes every driver number or its M3U order and advances across entries',async()=>{
  const p=setup();
  await p.add(['music.hes']);
  assert.equal(p.context.playlistSummary.textContent,'Playlist — 256 tracks · 1 selected');
  assert.equal(p.list.children[0].children[0].textContent,'music.hes · Subtune 0');
  assert.equal(p.list.children[0].children[0].children[0].textContent,'∞');
  assert.equal(p.list.children[0].children[0].children[0].title,'Plays until stopped');
  await p.context.selectPlaylistTrack(255,true);
  assert.equal(p.list.children.at(-1).children[0].textContent,'music.hes · Subtune 255');
  const list=new TextEncoder().encode('music.hes::HES,$03,Stage Clear,7,,0\nmusic.hes::HES,$02,Poison Mind,15,-,10');
  await p.context.importPlaylistFiles([{name:'music.hes'},{name:'music.m3u',arrayBuffer:async()=>list.buffer}]);
  assert.deepEqual(p.list.children.map(r=>r.children[0].children[0].textContent),['0:07','0:40']);
  assert.deepEqual(p.list.children.map(r=>r.children[0].textContent),['music.hes · 3 · Stage Clear','music.hes · 2 · Poison Mind']);
  await p.context.advancePlaylist();
  assert.equal(p.list.children[1].children[0].attributes['aria-current'],'true');
});

test('NSF default song, M3U ordering, hex IDs and timing select the right playlist rows',async()=>{
  const p=setup(),header=new Uint8Array(128);
  header.set([78,69,83,77,26,1,3,2,0,128,0,128,32,128]);
  const song={name:'test.nsf',arrayBuffer:async()=>header.buffer};
  await p.context.importPlaylistFiles([song]);
  assert.deepEqual(p.list.children.map(row=>row.children[0].textContent),
    ['test.nsf · Subtune 2','test.nsf · Subtune 3','test.nsf · Subtune 1']);
  const list=new TextEncoder().encode('test.nsf::NSF,$00,First,1,0.5,1,2\ntest.nsf::NSF,3,Last');
  await p.context.importPlaylistFiles([song,{name:'test.m3u',arrayBuffer:async()=>list.buffer}]);
  assert.deepEqual(p.list.children.map(row=>row.children[0].textContent),['test.nsf · 1 · First','test.nsf · 3 · Last']);
  assert.deepEqual(p.list.children.map(row=>row.children[0].children[0].textContent),['0:03','∞']);
});

test('MDX playlist retains its song for a later PDX import', async () => {
  const p = setup();
  await p.add(['song.mdx']);
  await p.add(['SAMPLES.PDX']);
  assert.deepEqual(p.calls, [['load', 'song.mdx'], ['load', 'song.mdx']]);
  assert.equal(p.list.children.length, 1);
});
