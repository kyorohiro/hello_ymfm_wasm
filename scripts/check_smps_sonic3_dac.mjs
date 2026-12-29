// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {sonic3DACSample} from '../docs/synth-smps/sonic3_dac.js';

const [root,helper]=process.argv.slice(2);
const input=readFileSync(join(root,'Z80Drv.bin'));
const probe=Uint8Array.from({length:16},(_,i)=>16*i+15-i);
for(let rate=0;rate<256;rate++) {
  const ref=execFileSync(helper,[rate],{input,encoding:'utf8'});
  const got=[];
  sonic3DACSample(probe,rate,(...row)=>got.push(row.join(' ')));
  assert.equal(got.join('\n')+'\n',ref,'DAC rate '+rate);
}
console.log('256 DAC rates matched, 8704 cycle-stamped writes');
