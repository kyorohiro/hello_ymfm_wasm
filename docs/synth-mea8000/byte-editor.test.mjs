// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFrameHex} from './byte-editor.js';
import {editableFrame,pack} from './frames.js';
test('every byte value round-trips in every position',()=>{
  for(let i=0;i<4;i++) for(let n=0;n<256;n++) {
    const raw=[0xa5,0x5a,0xff,0x10];
    raw[i]=n;
    assert.deepEqual(pack(editableFrame(raw)),raw);
  }
});
test('hex entry accepts only four complete bytes',()=>{
  for(const text of ['aa 91 CC 60',' AA91cc60 ']) assert.deepEqual(parseFrameHex(text),[170,145,204,96]);
  for(const text of ['AA 91 CC','A A 91 CC 60','AA 91 CC GG','0011223344']) assert.throws(()=>parseFrameHex(text));
});
