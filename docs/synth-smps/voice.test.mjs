// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {voiceDraft,commonFields,operatorFields} from './voice.js';
import {createProject,readHex} from './project.js';
import {parseSong} from './driver.js';
import {fmProbe} from './demo.js';
import {startClock,advance} from './clock.js';

test('one parameter changes only its bits including reserved bit preservation',()=>{
  for(const initial of [0,255]) {
    const original=Array(25).fill(initial);
    const text=original.map(v=>v?'ff':'00').join('  ')+' ; 01 AB';
    for(let op=0;op<=4;op++) {
      for(const [key,[offset,shift,mask]] of Object.entries(op?operatorFields:commonFields)) {
        const draft=voiceDraft(text);
        assert.equal(draft.state[op][key],initial?mask:0);
        assert.equal(draft.edit(op,key,draft.state[op][key]),text);
        const changed=draft.edit(op,key,initial?0:mask);
        assert.ok(changed.endsWith(' ; 01 AB'));
        const expected=original.slice();
        expected[offset+[0,0,2,1,3][op]]^=mask<<shift;
        assert.deepEqual([...readHex(changed)],expected);
      }
    }
  }
});

test('OP2 and OP3 reach distinct YM2612 registers only after Apply',()=>{
  const p=createProject(parseSong(fmProbe()));
  p.selected='fm/00.hex';
  const file=p.files.get(p.selected);
  const draft=voiceDraft(file.text);
  draft.edit(2,'tl',51);
  draft.edit(3,'tl',62);
  draft.edit(2,'rs',3);
  file.draft=draft.edit(3,'am',1);
  assert.equal(p.song.bytes[p.song.voice+23],56);
  const regs=new Map();
  advance(startClock(p.apply(),(reg,value,port)=>{if(!port) regs.set(reg,value);}));
  assert.equal(regs.get(0x48),51);
  assert.equal(regs.get(0x44),62);
  assert.equal(regs.get(0x58),0xdf);
  assert.equal(regs.get(0x64),0x80);
});

test('malformed drafts cannot be edited as parameters',()=>{
  assert.throws(()=>voiceDraft('ff'),/25 bytes/);
  assert.throws(()=>voiceDraft('xx'),/Line 1/);
});

import {previewTrack} from './voice_preview.js';

test('keyboard uses sequence FM writes and edits held drafts without another key-on',()=>{
  const song=parseSong(fmProbe());
  const draft=voiceDraft(createProject(song).files.get('fm/00.hex').text);
  const writes=[], expected=[];
  const clock=startClock(song,(...args)=>expected.push(args));
  expected.length=0;
  advance(clock);
  const track=previewTrack(draft.bytes,(...args)=>writes.push(args));
  track.play(0xa5);
  assert.deepEqual(writes,expected);
  writes.length=0;
  draft.edit(2,'tl',10);
  track.refresh();
  assert.ok(writes.some(([r,v])=>r===0x48 && v===10));
  assert.ok(!writes.some(([r])=>r===0x28));
  assert.equal(song.bytes.at(-2),56);
  track.play(null);
  assert.deepEqual(writes.at(-1),[0x28,0,0]);
});
