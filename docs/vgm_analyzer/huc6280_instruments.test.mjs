// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {scanHuc6280Waves} from './huc6280_instruments.js';

test('HuC6280 groups audible tables across channels after writes at the same timestamp',()=>{
  const commands=[];
  const write=(r,v)=>commands.push(0xb9,r,v);
  const wait=()=>commands.push(0x61,100,0);
  write(1,255);
  for(const ch of [0,1,4]){
    write(0,ch);write(5,255);write(4,64);write(4,0);
    for(let i=0;i<32;i++)write(6,ch===4?31-i:i);
    if(ch===4)write(7,128);
    write(4,159);
    wait();
  }
  write(7,0);write(4,223);wait(); // DDA also masks CH5's table.
  write(4,159);wait();commands.push(0x66);
  const header=readFileSync(new URL('../../test/fixtures/huc6280-tone.vgm',import.meta.url)).subarray(0,256);
  const buffer=Buffer.concat([header,Buffer.from(commands)]);
  buffer.writeUInt32LE(buffer.length-4,4);
  const scan=scanHuc6280Waves(buffer);
  while(!scan.step()){}
  assert.deepEqual(scan.items.map(item=>[item.time,item.channel,[...item.channels]]),[[0,0,[0,1]],[400,4,[4]]]);
  assert.equal(scan.items[0].pcm.length,32);
});
