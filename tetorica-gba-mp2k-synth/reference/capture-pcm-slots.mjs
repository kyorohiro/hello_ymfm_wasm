// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
export function capturePcmSlots(archive,mode,lead=0) {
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
      const data=side.subarray(480+(tick+lead)*224,480+(tick+lead+1)*224);
      assert.equal(data.length,224);
      return createHash('sha256').update(data).digest('hex');
    });
    blocks.push({fifo,slots:slots.flat()});
  }
  return blocks;
}
