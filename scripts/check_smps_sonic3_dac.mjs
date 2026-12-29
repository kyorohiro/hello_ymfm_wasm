// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {sonic3DACSample} from '../docs/synth-smps/sonic3_dac.js';

const [root,helper]=process.argv.slice(2);
const knuckles=existsSync(join(root,'Z80Drv_Final.bin'));
const input=readFileSync(join(root,knuckles?'Z80Drv_Final.bin':'Z80Drv.bin'));
const probe=Uint8Array.from({length:16},(_,i)=>16*i+15-i);
for(let rate=0;rate<256;rate++) {
  const ref=execFileSync(helper,[rate],{input,encoding:'utf8'});
  const got=[];
  sonic3DACSample(probe,rate,(...row)=>got.push(row.join(' ')));
  assert.equal(got.join('\n')+'\n',ref,'DAC rate '+rate);
}
console.log('256 DAC rates matched, 8704 cycle-stamped writes');

// Costs include interrupt entry and return for these two synthetic RAM
// configurations only. No other tracks are active during this experiment.
const idleCost=knuckles?2447:2427,requestCost=knuckles?3348:3328;
let checks=0,startup=0;
const next={bytes:Uint8Array.of(0x21),rate:4};
for(const rate of [4,1,20,0]) {
  const delay=13*(rate||256),low=557+2*delay;
  const points=new Set([353,364,376,377,low-86,low-85]);
  for(let at=0;at<353;at++) {
    if(at<182 || at>=200) points.add(at);
  }
  for(const offset of [6,10,23,27,37,43,49,53,57,67,74,78])
    for(const d of [-1,0,1]) points.add(low+offset+d);
  const last=low+15*(271+2*delay);
  for(const offset of [-1,9,10,22,37,43,49,53,57,60]) points.add(last+offset);
  if(rate===4) for(let at=353;at<low+80;at++) points.add(at);
  for(const at of points) for(const request of [0,1]) {
    const ref=execFileSync(helper,[rate,at,request],{input,encoding:'utf8'})
      .trim().split('\n').filter(line=>[42,43].includes(Number(line.split(' ')[1])));
    const got=[];
    sonic3DACSample(probe,rate,(...row)=>got.push(row.join(' ')),
      {at,cost:request?requestCost:idleCost,next:request?next:null});
    assert.deepEqual(got,ref,JSON.stringify({rate,at,request}));
    if(at<353) startup++; else checks++;
  }
}
console.log(startup,'startup cases matched');
console.log(checks,'interrupt and retrigger cases matched');
for(let at=181;at<=200;at++) for(const request of [0,1]) {
  const ref=execFileSync(helper,[4,at,request,'pointer'],{input,encoding:'utf8'});
  const address=at===181 || at===200?'8000':at<189?'8200':'8100';
  assert.ok(ref.endsWith('pointer '+address+'\n'),'startup pointer at '+at);
}
console.log('40 startup pointer probes matched');
