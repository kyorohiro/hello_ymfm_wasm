// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {sections,editValue,readValue} from './table_editor.js';
import {readTable} from './timing.js';

test('E0 edits preserve all envelope direction and pace bits',()=>{
  for(let raw=0;raw<256;raw++){
    assert.equal(editValue(raw,readValue(raw,true),true),raw);
    for(let level=0;level<=15;level++)
      assert.equal(editValue(raw,level,true),16*level+raw%16);
  }
  assert.equal(editValue(2,-1,true),2);
  assert.equal(editValue(2,16,true),242);
});

test('E4 signed displacement agrees with playback and clamps at both ends',()=>{
  for(let raw=0;raw<256;raw++){
    const step=readTable(Uint8Array.of(1,raw),0x5200,'vibrato');
    assert.equal(readValue(raw,false),step());
    assert.equal(editValue(raw,readValue(raw,false),false),raw);
  }
  assert.equal(editValue(0,-129,false),128);
  assert.equal(editValue(0,128,false),127);
});

test('storage order skips jump operands and retains secondary banks',()=>{
  const bytes=Uint8Array.of(1,255,2,1,0,2,82,1,248,1,8,0,7,82,255,0);
  assert.deepEqual(sections(bytes,0x5200),[
    {address:0x5200,entries:[0,2],jump:0x5202},
    {address:0x5207,entries:[7,9],jump:0x5207},
    {address:0x520e,entries:[14],jump:null}
  ]);
  const read=readTable(bytes,0x5200,'vibrato');
  assert.deepEqual(Array.from({length:5},()=>read()),[-1,1,null,1,null]);
  for(const tail of [[1],[0],[0,1],[0,1,82],[0,2,82],[0,0,81]])
    assert.throws(()=>sections(Uint8Array.of(1,1,...tail),0x5200));
});
