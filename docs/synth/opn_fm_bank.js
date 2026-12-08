// SPDX-License-Identifier: BSD-3-Clause
import {FM_PRESETS} from '../js/megasynth-fm-presets.js';
import {isCheckpointPath} from '../js/tetorica_virtual_files/filesystem.js';
import {createTfiFromPreset, parseTfi} from '../js/tfi.js';
import {createVgiFromPreset, parseVgi} from '../js/vgi.js';
import {zipSync} from '../playground/vendor/fflate.js';

export function createOpnFmBank(fs, readJsonVoices, jsonPath) {
  const entries = Object.create(null);
  const used = new Set();
  function add(stem, voice) {
    let name = stem;
    for (let index = 2; used.has(name.toLowerCase()); index++) name = stem + '-' + index;
    used.add(name.toLowerCase());
    entries[name + '.tfi'] = createTfiFromPreset(voice);
    entries[name + '.vgi'] = createVgiFromPreset(voice);
  }
  for (const [id, voice] of Object.entries(FM_PRESETS)) add('built-in/' + id, voice);
  for (const directory of fs.listDirectories()) {
    if (isCheckpointPath(directory)) continue;
    for (const filename of fs.readdir(directory)) {
      const path = (directory === '/' ? '' : directory) + '/' + filename;
      if (isCheckpointPath(path) || !fs.has(path)) continue;
      const binary = /\.(tfi|vgi)$/i.exec(filename);
      if (!binary && !jsonPath.test(filename)) continue;
      const stem = 'files' + path.replace(/\.(?:(?:fm\.|opna\.)?json|tfi|vgi)$/i, '');
      try {
        const {data} = fs.get(path);
        if (binary) {
          add(stem, binary[1].toLowerCase() === 'tfi' ? parseTfi(data) : parseVgi(data));
        } else {
          const voices = readJsonVoices(typeof data === 'string' ? data : new TextDecoder().decode(data), path);
          voices.forEach((voice, index) => add(voices.length === 1 ? stem : stem + '/ch' + (index + 1), voice));
        }
      } catch (error) {
        throw new Error(path + ': ' + error.message);
      }
    }
  }
  return {bytes:zipSync(entries, {level:0}), count:used.size};
}
