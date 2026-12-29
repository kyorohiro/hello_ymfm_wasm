// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {decode} from './driver.js';
import {startClock} from './clock.js';
import {parseSonic3,decodeSonic3,sonic3Voice,sonic3Modulations,sonic3Envelope,sonic3ModStep} from './sonic3.js';

function songWith(bytes,global=false) {
  const b=new Uint8Array(10+bytes.length+(global?0:25));
  b.set([global?0xd8:10+bytes.length,global?0x17:0x80,1,0,1,90,10,128,0,0]);
  b.set(bytes,10);
  return parseSonic3(b,'probe.8000.s3k');
}
const row=(bytes,label='FM1')=>decodeSonic3(songWith(bytes,true),0x800a,label);

test('Sonic 3 commands stay separate from the Sonic 2 decoder and clock',()=>{
  const song=songWith([0xe3]);
  assert.throws(()=>decode(song,0x800a,'FM1'),/decodeSonic3/);
  assert.throws(()=>startClock(song),/Sonic 3/);
  assert.equal(row([0xe3]).name,'END MUTE');
  assert.equal(row([0xf9]).name,'RETURN');
  assert.equal(row([0xeb,0,34,128]).target,0x8022);
  assert.equal(row([0xff,3,0,0,2,1,2]).next,0x8011);
  assert.throws(()=>row([0xff,8]),/Unknown/);
  assert.throws(()=>row([0xef,128]),/Truncated/);
  assert.equal(row([0xf1,4,2],'PSG2').modulation,4);
  assert.equal(row([0xf1,4,2]).modulation,2);
  assert.equal(row([0xf4,7]).modulation,7);
});
test('Sonic 3 FM selection distinguishes local, shared and explicit song references',()=>{
  const local=songWith([0xef,0]),global=songWith([0xef,0],true);
  local.bytes[12]=42;
  const bank=new Uint8Array(25).fill(17),voice=row([0xef,0]);
  assert.equal(sonic3Voice(local,voice,bank)[0],42);
  assert.equal(sonic3Voice(global,voice,bank)[0],17);
  assert.throws(()=>sonic3Voice(global,voice),/Missing/);
  const ext=row([0xef,128,129]),songs=new Map([[129,global]]);
  assert.throws(()=>sonic3Voice(local,ext,bank,songs),/unverified/);
  local.bankId=global.bankId=4;
  assert.equal(sonic3Voice(local,ext,bank,songs)[0],17);
  assert.equal(row([0xef,128,9],'PSG1').envelope,9);
  assert.throws(()=>sonic3Voice(local,row([0xef,1])),/Missing/);
});
test('Modulat.lst uses record order and rejects truncated records',()=>{
  const input=Uint8Array.from([...new TextEncoder().encode('LST_ENV'),8,
    ...Array.from({length:8},(_,i)=>[1,65,2,i,131]).flat()]);
  const bank=sonic3Modulations(input);
  assert.throws(()=>sonic3Modulations(input.slice(0,-1)),/Invalid/);
  const env=sonic3Envelope(bank,2);
  assert.equal(env.step(65535),0);
  assert.equal(env.step(100),null);
  assert.equal(env.state.held,true);
});
test('Retail loop and multiplier read low memory. Signed offsets wrap at 16 bits',()=>{
  const state=()=>({index:0,multiplier:0});
  const memory={low:i=>i===1?2:0,atIndex:()=>255};
  assert.equal(sonic3ModStep([130,7,3],state(),100,memory),103);
  assert.equal(sonic3ModStep([132,7,3],state(),100,memory),109);
  assert.equal(sonic3ModStep([130,0],state(),0,memory),65535);
  assert.throws(()=>sonic3ModStep([130,0],state(),0),/memory/);
  assert.throws(()=>sonic3ModStep([128],state(),0),/loop/);
});
