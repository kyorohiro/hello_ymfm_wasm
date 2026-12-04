// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2];
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
for (const [key,period] of [[48,1046],[60,1547],[72,1797]]) {
  for (const duty of [0,1,2,3]) {
    const trace=execFileSync(process.execPath,[capture,archive,'01b Title.minigsf','28','1','square1-'+key+'-'+duty],
      {encoding:'utf8',stdio:['ignore','pipe','pipe']});
    const writes=trace.trim().split('\n').map(line=>{
      const [clock,event,address,value]=line.split(',');
      assert.equal(event,'Q');
      return {clock:Number(clock),address:Number(address),value:Number(value)};
    });
    const onset=writes.findIndex(w=>w.address===2);
    assert.ok(onset>=0);
    const note=writes.slice(onset);
    assert.deepEqual(note.map(w=>[w.address,w.value]),[
      [2,duty<<6],[4,period&255],[5,period>>8],[3,0xf8],[5,0x80|(period>>8)],[3,8],[5,0x80],
    ]);
    assert.equal(Math.round((note[6].clock-note[4].clock)/280896),8);
  }
}
console.log('MP2K square 1: 3 keys × 4 duties, period, gate and release writes match.');
