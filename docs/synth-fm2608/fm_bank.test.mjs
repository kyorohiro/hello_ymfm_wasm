// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createVirtualFileSystem} from '../js/tetorica_virtual_files/filesystem.js';
import {parseTfi} from '../js/tfi.js';
import {parseVgi} from '../js/vgi.js';
import {unzipSync} from '../playground/vendor/fflate.js';
import {createOpnFmBank} from '../synth/opn_fm_bank.js';
import {FM2608_VOICE_FORMAT, readFm2608BankVoices} from './code_project.js';
import {createDefaultPreset, FM_PRESETS} from './preset.js';

test('OPNA bank includes each full-preset channel and only the captured FM voice in a tagged preset', () => {
  const fs = createVirtualFileSystem();
  const sound = createDefaultPreset();
  sound.fm.forEach((voice, channel) => {
    voice.algorithm = channel;
    voice.feedback = 7 - channel;
    voice.pan = {left:true, right:false};
    voice.ams = 2;
    voice.pms = 5;
    voice.operators.forEach((op, index) => {op.multi = index + 1; op.tl = channel * 8 + index;});
  });
  const imported = section => ({...sound, importedVoice:{section, channel:2}});
  const compact = {format:FM2608_VOICE_FORMAT, version:1, name:'Lead', importedVoice:{section:'fm', channel:'auto'}, voice:sound.fm[1], lfo:sound.lfo};
  const write = (path, value) => fs.writeFiles([{path, data:JSON.stringify(value)}]);
  write('/presets/song.json', sound);
  write('/lead.opna.json', imported('fm'));
  write('/lead.fm.json', compact);
  write('/drum.opna.json', imported('rhythm'));
  write('/config.json', {version:1});
  write('/presets/song.json', {...sound, name:'Edited'});
  const {bytes, count} = createOpnFmBank(fs, readFm2608BankVoices, /\.json$/i);
  const files = unzipSync(bytes);
  assert.equal(count, Object.keys(FM_PRESETS).length + 8);
  assert.equal(Object.keys(files).length, count * 2);
  for (const [index, voice] of sound.fm.entries()) {
    for (const [format, parse] of [['tfi', parseTfi], ['vgi', parseVgi]]) {
      const decoded = parse(files['files/presets/song/ch' + (index + 1) + '.' + format]);
      assert.equal(decoded.algorithm, voice.algorithm);
      assert.equal(decoded.feedback, voice.feedback);
      for (const [op, source] of voice.operators.entries()) {
        const {am, ...portable} = source;
        assert.deepEqual(decoded.operators[op + 1], portable);
      }
      if (format === 'vgi') {
        assert.deepEqual(decoded.pan, voice.pan);
        assert.equal(decoded.ams, voice.ams);
        assert.equal(decoded.pms, voice.pms);
      }
    }
  }
  assert.equal(parseVgi(files['files/lead.vgi']).algorithm, 1);
  assert.equal(parseVgi(files['files/lead-2.vgi']).algorithm, 2);
});
