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
