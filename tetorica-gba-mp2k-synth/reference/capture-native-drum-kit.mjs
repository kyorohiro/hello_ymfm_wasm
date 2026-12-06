// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {capturePcmSlots} from './capture-pcm-slots.mjs';

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const cases=[];
for (const name of ['older','newer','neighbor','pan-default','pan-disabled','pan-stereo','pan-reverse']) {
  const mode='kit-native-'+name;
  const blocks=capturePcmSlots(archive,mode);
  if (name!=='neighbor') {
    const owners=tick=>[0,6].map(i=>[blocks[tick].slots[i],blocks[tick].slots[i+3]]);
    assert.deepEqual(owners(4),[[1,60],[1,62]]);
    assert.deepEqual(owners(8),name!=='newer'?[[2,60],[1,62]]:[[1,60],[2,62]]);
  }
  cases.push({name,blocks});
}
const blocks=name=>cases.find(entry=>entry.name===name).blocks;
assert.deepEqual(blocks('pan-default'),blocks('pan-disabled'));
for (const tick of [0,4,6,10,14]) {
  assert.notDeepEqual(blocks('pan-stereo')[tick].fifo,blocks('pan-reverse')[tick].fifo);
}
console.log('[\n'+cases.map(entry=>JSON.stringify(entry)).join(',\n')+'\n]');
