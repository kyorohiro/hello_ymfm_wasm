// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createOpl3FmCursor} from './opl3_fm_monitor.js';

for (const kind of ['ymf262','ymf278b']) test(kind+' displays either half of a bank-2 pair and restores it after seek',()=>{
  const cmds=[];
  const write=(port,r,v)=>cmds.push(...(kind==='ymf262'?[0x5e+port,r,v]:[0xd0,port,r,v]));
  write(1,5,1);write(1,4,8);write(1,0xc0,15);write(1,0xc3,1);
  write(1,0xb0,0x31);
  [0,3,8,11].forEach((off,i)=>write(1,0x40+off,5+i));
  if(kind==='ymf278b')write(2,0x40,99);
  cmds.push(0x70);write(1,4,0);write(0,0xbd,33);cmds.push(0x66);
  const bytes=new Uint8Array(256+cmds.length), h=new DataView(bytes.buffer);
  bytes.set([86,103,109,32]);h.setUint32(8,0x171,true);h.setUint32(0x34,204,true);
  h.setUint32(kind==='ymf262'?0x5c:0x60,kind==='ymf262'?14318180:33868800,true);bytes.set(cmds,256);
  const cursor=createOpl3FmCursor(bytes,kind);cursor.seek(0);
  const voice=cursor.voice(9);assert.deepEqual(cursor.voice(12),voice);
  assert.equal(voice.route,'OP1 + (OP2 → OP3) + OP4');
  assert.deepEqual(voice.operators.map(op=>op.totalLevel),[5,6,7,8]);
  assert.equal(cursor.keyed(12),true);cursor.seek(1);
  assert.equal(cursor.voice(12).operators.length,2);assert.equal(cursor.keyed(12),false);
  assert.equal(cursor.keyed(7),true);assert.equal(cursor.keyed(8),false);
  cursor.seek(0);assert.deepEqual(cursor.voice(12),voice);
});
