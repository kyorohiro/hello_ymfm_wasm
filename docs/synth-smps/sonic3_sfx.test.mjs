// SPDX-License-Identifier: BSD-3-Clause
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sfxHeaders,inspectSfx} from './sonic3_sfx.js';

test('SFX requests retain aliases and parallel FM and PSG tracks',()=>{
  const pointers=new Uint8Array(346),bank=new Uint8Array(32768);
  for(let i=1;i<pointers.length;i+=2) pointers[i]=128;
  bank.set([32,128,1,2,128,2,16,128,254,3,128,192,17,128,0,1,242,242]);
  const rows=sfxHeaders(pointers,bank);
  bank.fill(0);
  assert.equal(rows.length,173);
  assert.equal(rows[0].id,0x33);
  assert.equal(rows.at(-1).id,0xdf);
  assert.deepEqual(rows.at(-1).tracks,[
    {label:'FM3',pc:32784,transpose:-2,attenuation:3,first:'END'},
    {label:'PSG3',pc:32785,transpose:0,attenuation:1,first:'END'}
  ]);
  pointers[1]=0;
  assert.throws(()=>sfxHeaders(pointers,bank),/pointer/);
  pointers[0]=pointers[1]=255;
  assert.throws(()=>sfxHeaders(pointers,bank),/header/);
});

test('reject unrelated ROM images before parsing',async()=>{
  await assert.rejects(inspectSfx(new File([new Uint8Array(0x200000)],'wrong.bin')),/retail/);
});
