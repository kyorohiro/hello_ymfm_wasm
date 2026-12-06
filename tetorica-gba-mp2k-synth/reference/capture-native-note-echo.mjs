// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {capturePcmSlots} from './capture-pcm-slots.mjs';

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const cases=[];
for (const settings of [[0,0,0,0],[0,0,80,4],[48,9,0,0],[48,9,80,4],[48,9,48,9]]) {
  const blocks=capturePcmSlots(archive,'native-note-echo-'+settings.join('-'),2);
  assert.equal(blocks[10].slots[5],settings[0] || 31);
  assert.equal(blocks[13].slots[11],Math.max(settings[2],63));
  cases.push({settings,blocks});
}
console.log('[\n'+cases.map(c=>JSON.stringify(c)).join(',\n')+'\n]');
