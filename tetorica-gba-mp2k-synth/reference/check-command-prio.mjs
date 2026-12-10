// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const archive=process.argv[2];
if (!archive) throw Error('Pass the AE7J Fire Emblem GSF archive');
const capture=fileURLToPath(new URL('./capture.mjs',import.meta.url));
for (const mode of ['7','8','9','free']) {
  const output=execFileSync(process.execPath,[capture,archive,'000a Chapter Introduction.minigsf',
    '24','1','chapter-prio-'+mode,'--scan-song'],{encoding:'utf8'});
  const rows=output.trim().split('\n').map(line=>line.split(',').map(Number));
  const keys=frame=>rows.filter(row=>row[0]===frame).map(row=>row[3]);
  assert.deepEqual(keys(4),mode==='free'?[48]:[48,49,50,51,52,53,54]);
  assert.deepEqual(keys(20),mode==='free'?[48,72]:[48,49,50,51,52,53,72]);
  console.log(mode,keys(4),'->',keys(20));
}
