// SPDX-License-Identifier: BSD-3-Clause
import {createTfiFromPreset, parseTfi} from '../js/tfi.js';
import {createVgiFromPreset, parseVgi} from '../js/vgi.js';

export function mountFmCaptureFormat(input, key) {
  try { input.value = localStorage.getItem(key) ?? 'fm.json'; } catch {}
  if (!input.value) input.value = 'fm.json';
  input.addEventListener('change', () => {
    try { localStorage.setItem(key, input.value); } catch {}
  });
}

export function fmCaptureFile(channel, format, voice, document, occupied) {
  let data;
  if (format === 'fm.json') data = JSON.stringify(document, null, 2) + '\n';
  else if (format === 'tfi') data = createTfiFromPreset(voice);
  else if (format === 'vgi') data = createVgiFromPreset(voice);
  else throw Error('Unknown FM capture format.');
  const stem = '/presets/FM CH' + (channel + 1);
  let path = stem + '.' + format;
  for (let n = 2; occupied(path); n++) path = stem + ' (' + n + ').' + format;
  return {path, data};
}

export function readPortableFmVoice(path, data) {
  const voice = /\.tfi$/i.test(path) ? parseTfi(data) : parseVgi(data);
  return {...voice, operators:voice.operators.slice(1)};
}

export function renderSavedFmPresets(select, paths) {
  if (!select) return;
  const option = (value, text) => {
    const node = select.ownerDocument.createElement('option');
    node.value = value;
    node.textContent = text;
    return node;
  };
  const prompt = option('', paths.length ? 'Load FM preset…' : 'No saved FM presets');
  prompt.disabled = true;
  select.replaceChildren(prompt, ...paths.map(path => option(path, path.replace(/^\/presets\//, ''))));
  select.selectedIndex = 0;
}
