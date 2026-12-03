// SPDX-License-Identifier: BSD-3-Clause
import { createVirtualFileWorkspace } from '../js/tetorica_virtual_files/workspace.js';
import { presets, pack } from './frames.js';

import { englishPresetFiles, englishExample } from './english-presets.js';
import { japanesePresetFiles, japaneseReadme } from './japanese-presets.js';

export const defaultMixerVolume=100;

export const starter = `const speech = await useSoundChip("mea8000");
liveLoop("voice", async () => {
  speech.noteOn(CH1, "C3", speech.selectedPreset());
  await sleep(0.25);
  speech.noteOff(CH1);
  await sleep(0.15);
});
`;
const noiseExample = `const speech = await useSoundChip("mea8000");
let long = false;
liveLoop("syllable", async () => {
  const preset = await speech.readPreset("/presets/さ.json");
  // Byte 4, bits 5–6: duration code 0 = 8 ms, 3 = 64 ms.
  preset.frames[0][3] = (preset.frames[0][3] & 0x9f) | ((long ? 3 : 0) << 5);
  speech.noteOn(CH1, "C3", preset);
  long = !long;
  await sleep(0.24);
  speech.noteOff(CH1);
  await sleep(0.12);
});
`;

const sweepPath='/examples/formant-sweep.js';
const sweepExample = `const speech = await useSoundChip("mea8000");
const targetF2 = 27; // F2 table index 0–31. Try 17, then Apply.
const frameMs = 32;  // Choose 8, 16, 32 or 64 ms per frame.

const durationCode = [8, 16, 32, 64].indexOf(frameMs);
if (durationCode < 0 || !Number.isInteger(targetF2) || targetF2 < 0 || targetF2 > 31) {
  throw Error("Use an F2 index from 0 to 31 and a frame duration of 8, 16, 32 or 64 ms.");
}
const startF2 = 9; // 740 Hz
const frames = [];
for (let step = 0; step <= 16; step++) {
  const fraction = 1 - Math.abs(step - 8) / 8;
  const f2 = Math.round(startF2 + (targetF2 - startF2) * fraction);
  // Four chip bytes: bandwidths, F3/F2, F1/amplitude, amplitude/duration/pitch delta.
  frames.push([0xa5, (5 << 5) | f2, (18 << 3) | 4, 0x80 | (durationCode << 5)]);
}

liveLoop("formant-sweep", async () => {
  speech.noteOn(CH1, "C3", {version: 1, pitch: 65, frames});
  await sleep(frames.length * frameMs / 1000);
  speech.noteOff(CH1);
  await sleep(0.20);
});
`;

const heldFrameExample = `const speech = await useSoundChip("mea8000");
const targetF2Hz = 2400; // Try 1179 or 1639 Hz, then Apply.
const targetBW2Hz = 50;  // Choose 50, 125, 309 or 726 Hz.
const holdSeconds = 0.6;

liveLoop("held-frame", async () => {
  // One quiet voiced frame: F2 starts at 740 Hz, BW2 at 309 Hz.
  speech.setPreset(CH1, {version: 1, pitch: 65, frames: [[0x95, 0xa9, 0x94, 0xc0]]});
  speech.keyOn(CH1);
  await sleep(holdSeconds);

  speech.setFrame(CH1, 0, {f2Hz: targetF2Hz});
  await sleep(holdSeconds);
  speech.setFrame(CH1, 0, {bw2Hz: targetBW2Hz});
  await sleep(holdSeconds);

  speech.noteOff(CH1); // Release with a short fade before repeating.
  await sleep(0.25);
});
`;
const irohaExample = `const speech = await useSoundChip("mea8000");
const holdSeconds = 0.5;
const gapSeconds = 0.05;
const linePause = 0.45;

// Recite each written kana. The factory voice uses i for ゐ and e for ゑ.
const iroha = [
  "i ro ha ni ho he to",  // いろはにほへと
  "chi ri nu ru wo",      // ちりぬるを
  "wa ka yo ta re so",    // わかよたれそ
  "tsu ne na ra mu",      // つねならむ
  "u i no o ku ya ma",    // うゐのおくやま
  "ke fu ko e te",        // けふこえて
  "a sa ki yu me mi shi", // あさきゆめみし
  "e hi mo se su",        // ゑひもせす
];
const gojuon = [
  "a i u e o", "ka ki ku ke ko", "sa shi su se so",
  "ta chi tsu te to", "na ni nu ne no", "ha hi fu he ho",
  "ma mi mu me mo", "ya yu yo", "ra ri ru re ro", "wa wo n",
];
const lines = iroha; // Change to gojuon and Apply for the modern kana rows.
let line = 0;

liveLoop("kana-recital", async () => {
  for (const name of lines[line].split(" ")) {
    const preset = await speech.readPreset("/presets/jp/" + name + ".json");
    speech.setPreset(CH1, preset);
    speech.keyOn(CH1);
    await sleep(holdSeconds);
    speech.noteOff(CH1);
    await sleep(gapSeconds);
  }
  line = (line + 1) % lines.length;
  await sleep(linePause);
});
`;
const previousCompareExample = `const speech = await useSoundChip("mea8000");
const pair = ["ra", "pa"]; // Try ["su", "tsu"] or ["sa", "shi"], then Apply.
const note = "C3";
const holdSeconds = 0.5;
const gapSeconds = 0.25;

liveLoop("jp-compare", async () => {
  for (const name of pair) {
    const preset = await speech.readPreset("/presets/jp/" + name + ".json");
    log(name);
    speech.noteOn(CH1, note, preset);
    await sleep(holdSeconds);
    speech.noteOff(CH1);
    await sleep(gapSeconds);
  }
});
`;
const compareExample = `const speech = await useSoundChip("mea8000");
const byVowel = false; // true: compare the selected rows at the same vowel.
const rows = [
  "pa pi pu pe po",    // パピプペポ
  "ba bi bu be bo",    // バビブベボ
  "da di du de do",    // ダヂヅデド
  "ga gi gu ge go",    // ガギグゲゴ
  "za ji zu ze zo",    // ザジズゼゾ
  "ra ri ru re ro",    // ラリルレロ
  "ha hi fu he ho",    // ハヒフヘホ
  "ta chi tsu te to",  // タチツテト
  "ka ki ku ke ko",    // カキクケコ
  "sa shi su se so",   // サシスセソ
  "na ni nu ne no",    // ナニヌネノ
  "ma mi mu me mo",    // マミムメモ
  "ya yu yo",          // ヤユヨ
  "wa wo",             // ワヲ
  "a i u e o",         // アイウエオ
  "n",                 // ン
];
// For just pa/ba, pi/bi, ... set byVowel to true and use rows.slice(0, 2).
const selectedRows = rows;
const holdSeconds = 0.5;
const gapSeconds = 0.10;
const groups = selectedRows.map(row => row.split(" "));
const sounds = groups.flat();
const sequence = byVowel
  ? ["a", "i", "u", "e", "o", "n"].map(v => sounds.filter(s => s.endsWith(v))).filter(group => group.length)
  : groups;
let groupIndex = 0;

liveLoop("jp-compare", async () => {
  for (const name of sequence[groupIndex]) {
    const preset = await speech.readPreset("/presets/jp/" + name + ".json");
    log(name);
    speech.noteOn(CH1, "C3", preset);
    await sleep(holdSeconds);
    speech.noteOff(CH1);
    await sleep(gapSeconds);
  }
  groupIndex = (groupIndex + 1) % sequence.length;
  await sleep(0.4);
});
`;
const factoryExamples=[
  {revision:14,path:'/examples/scheduled-vowel.js',data:`const speech = await useSoundChip("mea8000");
const vowel = await speech.readPreset("/presets/en/iy.json");
const phrase = speech.build(b => {
  b.setPreset(CH1, vowel);
  b.setFrame(CH1, 0, { durationMs: 8, amp: 4 });
  b.keyOn(CH1);
  b.atSeconds(0.08).setFrame(CH1, 0, { amp: 8 });
  b.atSeconds(0.20).setFrame(CH1, 0, { f1Hz: 440, amp: 6 });
  b.atSeconds(0.34).setFrame(CH1, 0, { amp: 3 });
  b.atSeconds(0.40).noteOff(CH1);
});
const changes = await speech.compile(phrase);
log(changes.length + " timed voice changes");
await speech.schedule(phrase, { name: "vowel", repeatSeconds: 0.7 });
`},
  {revision:13,path:'/examples/en-vowels.js',data:englishExample},
  {revision:11,path:'/examples/jp-compare.js',data:compareExample},
  {revision:10,path:'/examples/iroha.js',data:irohaExample},
  {revision:5,path:sweepPath,data:sweepExample},
  {revision:6,path:'/examples/held-frame.js',data:heldFrameExample},
  {revision:7,path:'/examples/jp-phrase.js',data:`const speech = await useSoundChip("mea8000");
const syllables = ["sa", "ku", "ra"]; // Edit the romaji names and Apply.
const frames = [];
for (const name of syllables) {
  const preset = await speech.readPreset("/presets/jp/" + name + ".json");
  frames.push(...preset.frames);
}
const ms = frames.reduce((sum, row) => sum + (8 << ((row[3] >> 5) & 3)), 0);
liveLoop("jp-phrase", async () => {
  speech.noteOn(CH1, "C3", {version: 1, pitch: 65, frames});
  await sleep(ms / 1000);
  speech.noteOff(CH1);
  await sleep(0.45);
});
`}
];

export { validatePreset } from './frames.js';
export const channelPreset='/presets/ch1.json';

export function factoryWorkspace() {
  const entries = [{path:'/index.js',data:starter},{path:'/examples/noise-length.js',data:noiseExample},...factoryExamples.map(({path,data})=>({path,data}))];
  for (const [name, frames] of Object.entries(presets)) {
    entries.push({path:'/presets/'+name+'.json',data:JSON.stringify({version:1,pitch:65,frames:frames.map(pack)})});
  }
  entries.push({path:channelPreset,data:JSON.stringify({version:1,pitch:65,frames:presets['あ'].map(pack)})});
  return createVirtualFileWorkspace([...entries,...japanesePresetFiles(),japaneseReadme,...englishPresetFiles()]);
}

export function loadProject(storage) {
  const key = 'tetorica.mea8000.project.v1';
  const workspace = factoryWorkspace();
  let volume=defaultMixerVolume, masterVolume=100;
  let protectPresets=true;
  let previous = storage.getItem(key);
  let instrument = '/presets/あ.json';
  if (previous) {
    const record = JSON.parse(previous);
    workspace.restore(record.workspace);
    protectPresets=record.protectPresets!==false;
    // Update only the original two factory frames, keeping the audition pitch.
    const path='/presets/さ.json';
    const file=workspace.working.get(path);
    if ((record.factoryRevision ?? 1)<3 && file && !workspace.isDirty(path)) {
      const oldFrames=[157,154].map(ampByte=>JSON.stringify([[21,254,ampByte,112],[165,177,206,96]]));
      let voice;
      try { voice=JSON.parse(file.data); } catch { /* Keep unrecognized presets. */ }
      if (voice?.version===1 && oldFrames.includes(JSON.stringify(voice.frames))) {
        workspace.working.writeText(path,JSON.stringify({...voice,frames:presets['さ'].map(pack)}));
        workspace.save(path);
      }
    }
    const glide='/presets/あ → い.json';
    const glideFile=workspace.working.get(glide);
    if ((record.factoryRevision ?? 1)<4 && glideFile && !workspace.isDirty(glide)) {
      let preset;
      try { preset=JSON.parse(glideFile.data); } catch { /* Preserve custom files. */ }
      const previousFrames=[[165,177,206,96],[165,219,78,96]];
      if (preset?.version===1 && JSON.stringify(preset.frames)===JSON.stringify(previousFrames)) {
        workspace.working.writeText(glide,JSON.stringify({...preset,frames:presets['あ → い'].map(pack)}));
        workspace.save(glide);
      }
    }
    for(const {revision,path,data} of factoryExamples) {
      if((record.factoryRevision ?? 1)>=revision) continue;
      const available=[workspace.working,workspace.saved].every(fs=>{
        const directories=fs.listDirectories();
        return directories.includes('/examples') && !directories.includes(path) && !fs.has(path);
      });
      if(available) {
        workspace.working.writeText(path,data);
        workspace.save(path);
      }
    }
    const comparePath='/examples/jp-compare.js';
    if ((record.factoryRevision ?? 1)<12 && !workspace.isDirty(comparePath) &&
        workspace.working.get(comparePath)?.data===previousCompareExample) {
      workspace.working.writeText(comparePath,compareExample);
      workspace.save(comparePath);
    }
    if((record.factoryRevision ?? 1)<13 && [workspace.working,workspace.saved].every(fs=>
      fs.listDirectories().includes('/presets') && !fs.has('/presets/en'))) {
      for(const {path,data} of englishPresetFiles()) {
        if([workspace.working,workspace.saved].some(fs=>fs.has(path)||fs.listDirectories().includes(path))) continue;
        workspace.working.writeText(path,data);
        workspace.save(path);
      }
    }
    if((record.factoryRevision ?? 1)<7 && [workspace.working,workspace.saved].every(fs=>
      fs.listDirectories().includes('/presets') && !fs.has('/presets/jp'))) {
      for(const {path,data} of japanesePresetFiles()) {
        if([workspace.working,workspace.saved].some(fs=>fs.has(path)||fs.has(path.slice(0,path.lastIndexOf('/')))||fs.listDirectories().includes(path))) continue;
        workspace.working.writeText(path,data);
        workspace.save(path);
      }
    }
    if((record.factoryRevision ?? 1)<8 && [workspace.saved,workspace.working].every(fs=>
      fs.listDirectories().includes('/presets/jp') && !fs.has(japaneseReadme.path) && !fs.listDirectories().includes(japaneseReadme.path))) {
      workspace.working.writeText(japaneseReadme.path,japaneseReadme.data);
      workspace.save(japaneseReadme.path);
    }
    if((record.factoryRevision ?? 1)<9) {
      const previousTapFrames={
        "ra.json":[[85,179,43,0],[85,175,152,128],[85,175,156,96]],
        "ri.json":[[85,211,43,0],[85,217,48,128],[85,217,52,96]],
        "ru.json":[[85,147,43,0],[85,142,80,128],[85,142,84,96]],
        "re.json":[[85,179,43,0],[85,182,104,128],[85,182,108,96]],
        "ro.json":[[85,179,43,0],[85,167,104,128],[85,167,108,96]],
        "onsets/r.json":[[85,179,43,0],[85,175,152,128]]
      };
      for(const {path,data} of japanesePresetFiles()) {
        const old=previousTapFrames[path.slice('/presets/jp/'.length)];
        if(!old || workspace.isDirty(path)) continue;
        const original=JSON.stringify({version:1,pitch:65,frames:old});
        if(workspace.working.get(path)?.data!==original) continue;
        workspace.working.writeText(path,data);
        workspace.save(path);
      }
    }
    if(Number.isInteger(record.masterVolume) && record.masterVolume>=0 && record.masterVolume<=480) masterVolume=record.masterVolume;
    instrument = record.instrument;
    if (Number.isInteger(record.volume) && record.volume>=0 && record.volume<=480) volume=record.volume;
  } else {
    const prefix = 'tetorica.mea8000.file/';
    for (const item of Object.keys(storage).filter(item => item.startsWith(prefix))) {
      const name = item.slice(prefix.length);
      const path = '/presets/saved/'+encodeURIComponent(name)+'.json';
      workspace.working.writeText(path,storage.getItem(item));
      if (storage.getItem('tetorica.mea8000.selection') === name) instrument = path;
    }
  }
  return { workspace, instrument, volume, masterVolume, protectPresets, persist(instrument,volume=defaultMixerVolume,snapshot=workspace.snapshot(),master=100) {
    if (storage.getItem(key)!==previous) throw Error('Another tab saved this project. Reload to use its changes.');
    const next=JSON.stringify({workspace:snapshot,instrument,volume,masterVolume:master,protectPresets:this.protectPresets,factoryRevision:14});
    storage.setItem(key,next);
    previous=next;
  }};
}
