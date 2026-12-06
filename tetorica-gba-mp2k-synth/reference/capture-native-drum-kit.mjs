// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2];
if (!archive) throw Error('Pass the local Klonoa GSF archive');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
const cases=[];
for (const name of ['older','newer','neighbor','pan-default','pan-disabled','pan-stereo','pan-reverse']) {
  const mode='kit-native-'+name;
  const rows=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','16','1',mode],
    {encoding:'utf8'}).trim().split('\n').map(line=>line.split(','));
  const writes=rows.filter(row=>row[1]==='U');
  assert.ok(writes.length);
  const slots=Array.from({length:4},()=>[0,0,0,0,0,0]);
  const sides=['A','B'].map(side=>Buffer.from(rows.filter(row=>row[1]==='W' && row[2]===side).map(row=>Number(row[3]))));
  const blocks=[];
  for (let tick=0;tick<32;tick++) {
    for (const [clock,,slot,raw,note,priority,level,address] of writes) {
      if (Math.round((clock-writes[0][0])/280896)!==tick) continue;
      const player=[0x03000008,0x03000288].indexOf(Number(address));
      if (+raw) assert.ok(player>=0);
      slots[slot]=+raw ? [raw&64?2:1,player,0,+note,+priority,+level] : [0,0,0,0,0,0];
    }
    const fifo=sides.map(side=>{
      const data=side.subarray(480+tick*224,480+(tick+1)*224);
      assert.equal(data.length,224);
      return createHash('sha256').update(data).digest('hex');
    });
    blocks.push({fifo,slots:slots.flat()});
  }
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
