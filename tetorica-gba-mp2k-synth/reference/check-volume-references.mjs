// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const [aria,stones,zero]=process.argv.slice(2);
if (!zero) throw Error('Pass the Aria of Sorrow, Sacred Stones and Zero Mission GSF ZIPs');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
function measure(zip,track,prefix,mode,ram=false) {
  const args=[capture,zip,track,ram?'90':'30','1',prefix+'-'+mode+'-0-repeat'];
  if (ram) args.push('--scan-song');
  const result=spawnSync(process.execPath,args,{encoding:'utf8',maxBuffer:16*1024*1024});
  if (result.error) throw result.error;
  const lines=result.stdout.trim().split('\n').filter(Boolean);
  return {status:result.status,lines};
}
const ariaTrack='01 Black Sun.minigsf',stonesTrack='01 The Valiant.minigsf',zeroTrack='01 Opening.minigsf';
let baseline;
for (const mode of ['plain','pitch','volume','pan']) {
  const ram=measure(aria,ariaTrack,'aria',mode,true);
  assert.equal(ram.status,0);
  const rows=ram.lines.map(line=>line.split(',').map(Number));
  assert.ok(rows.length>40);
  assert.ok(rows.every(row=>row[13]===0 && row[11]===95));
  assert.equal(new Set(rows.map(row=>row[5])).size,mode==='plain'?1:9);
  assert.deepEqual([...new Set(rows.map(row=>row.slice(7,9).join('/')))],['94/92','46/138']);
  const fifo=measure(aria,ariaTrack,'aria',mode);
  assert.equal(fifo.status,0);
  const writes=fifo.lines.filter(line=>line.includes(',W,')).map(line=>line.split(',').slice(2).join('/'));
  assert.deepEqual([...new Set(writes)].sort(),['A/0','A/45']);
  baseline??=writes;
  assert.deepEqual(writes,baseline);

  for (const [zip,name,prefix] of [[stones,stonesTrack,'stones'],[zero,zeroTrack,'zero']]) {
    const result=measure(zip,name,prefix,mode);
    const writes=result.lines.map(line=>line.split(',')).filter(row=>row[1]==='W');
    // Zero Mission's command trials do not complete the requested FIFO capture.
    assert.equal(result.status,prefix==='zero' && mode!=='plain'?3:0);
    for (const side of ['A','B']) {
      const values=writes.filter(row=>row[2]===side).map(row=>Number(row[3]));
      assert.ok(values.length>0);
      assert.equal(values.some(Boolean),mode==='plain');
    }
  }
}
console.log('Three reference drivers: 12 FIFO trials and four A2CE slot traces checked.');
