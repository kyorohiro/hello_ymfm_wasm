// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {envelopeDraft} from './psg_editor.js';
import {previewPSG} from './voice_preview.js';
import {attenuation} from './psg.js';
import {readHex,createProject} from './project.js';
import {parseSong} from './driver.js';
import {advance,startClock} from './clock.js';

test('PSG edits keep comments, arbitrary byte values and adjacent tokens',()=>{
  const text='00 10 ; FF\nfe 00';
  const draft=envelopeDraft(text);
  assert.equal(draft.change(2,254),text);
  assert.equal(draft.change(1,3),'00 03 ; FF\nfe 00');
  assert.equal(draft.change(2,4,true),'00 03 ; FF\n04 fe 00');
  assert.deepEqual([...readHex(draft.change(3,null))],[0,3,4,0]);
  assert.deepEqual(draft.values,[0,3,4,0]);
});

test('empty envelopes, invalid edits and implicit hold',()=>{
  const draft=envelopeDraft('; 80');
  assert.equal(draft.change(0,1,true),'; 80\n01');
  for(const bad of [128,-1,256,1.2,NaN]) assert.throws(()=>draft.change(0,bad));
  assert.deepEqual(draft.values,[1]);
  assert.equal(draft.change(0,null),'; 80\n');
  assert.throws(()=>envelopeDraft('00 80'));
  assert.throws(()=>envelopeDraft('00 '.repeat(65536)));
});

test('PSG preview agrees with applied attenuation, byte wrap, clamp and hold',()=>{
  const song=parseSong(Uint8Array.of(0,0,0,1,1,128,12,0,0,3,0,1,129,10,0xf2));
  song.psg={periods:[0x123],envelopes:[null,Uint8Array.of(0,16,1)]};
  const project=createProject(song);
  project.selected='psg/01.hex';
  const file=project.files.get(project.selected);
  const draft=envelopeDraft(file.text);
  file.draft=draft.change(2,255);
  assert.equal(song.psg.envelopes[1][2],1);
  const writes=[];
  const previewWrites=[];
  const preview=previewPSG({periods:song.psg.periods,values:draft.values,base:()=>3},v=>previewWrites.push(v));
  preview.play(129);
  for(let i=0;i<6;i++) preview.tick();
  const clock=startClock(project.apply(),null,x=>writes.push(x));
  writes.length=0;
  for(let i=0;i<7;i++) advance(clock);
  assert.deepEqual(draft.values.map(x=>attenuation(3,x)),[3,15,2]);
  assert.deepEqual(previewWrites,writes);
  assert.deepEqual(writes.slice(2),[0x93,0x9f,0x92]);
});

test('held PSG edits preserve the step, hold the tail and mute on release or empty draft',()=>{
  const writes=[], values=[1,2,3];
  let base=0;
  const preview=previewPSG({periods:[0x123],values,base:()=>base},v=>writes.push(v));
  preview.play(129);
  assert.deepEqual(writes,[0x83,0x12,0x91]);
  writes.length=0;
  values[0]=4;
  preview.refresh();
  preview.tick();
  preview.tick();
  preview.tick();
  base=2;
  preview.refresh();
  preview.play(null);
  preview.tick();
  preview.refresh();
  assert.deepEqual(writes,[0x94,0x92,0x93,0x95,0x9f]);
  preview.play(129);
  assert.equal(writes.at(-1),0x96);
  values.length=0;
  preview.refresh();
  assert.equal(writes.at(-1),0x9f);
});
