// SPDX-License-Identifier: BSD-3-Clause
import { createVirtualFileWorkspace } from '../js/tetorica_virtual_files/workspace.js';
import { presets, pack } from './frames.js';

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

export function validatePreset(data) {
  const byte = n => Number.isInteger(n) && n >= 0 && n <= 255;
  if (data?.version !== 1 || !byte(data.pitch) || !Array.isArray(data.frames) ||
      !data.frames.length || !data.frames.every(row => Array.isArray(row) && row.length === 4 && row.every(byte)))
    throw Error('Expected a version 1 MEA8000 preset with an initial pitch byte and four bytes per frame.');
  return data;
}

export function factoryWorkspace() {
  const entries = [{path:'/index.js',data:starter},{path:'/examples/noise-length.js',data:noiseExample}];
  for (const [name, frames] of Object.entries(presets)) {
    entries.push({path:'/presets/'+name+'.json',data:JSON.stringify({version:1,pitch:65,frames:frames.map(pack)})});
  }
  return createVirtualFileWorkspace(entries);
}

export function loadProject(storage) {
  const key = 'tetorica.mea8000.project.v1';
  const workspace = factoryWorkspace();
  let volume=100;
  let previous = storage.getItem(key);
  let instrument = '/presets/あ.json';
  if (previous) {
    const record = JSON.parse(previous);
    workspace.restore(record.workspace);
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
  return { workspace, instrument, volume, persist(instrument,volume=100,snapshot=workspace.snapshot()) {
    if (storage.getItem(key)!==previous) throw Error('Another tab saved this project. Reload to use its changes.');
    const next=JSON.stringify({workspace:snapshot,instrument,volume});
    storage.setItem(key,next);
    previous=next;
  }};
}
