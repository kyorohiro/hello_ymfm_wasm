// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {sonic3Music} from './sonic3_folder.js';
import {sonic3Clock} from './sonic3_clock.js';
import {sonic3Edit} from './sonic3_edit.js';
import {headerFields} from './header_editor.js';

function fixture() {
  const driver=new Uint8Array(7168);
  const bytes=Uint8Array.of(0xd8,0x17,1,0,1,0,10,128,0,0,0x80,2,0xf2);
  const folder=sonic3Music(driver,[['01 test.8000.s3k',bytes]]);
  folder.clock=(id,hooks)=>sonic3Clock(folder.songs.get(id),{driver},hooks);
  return {folder,bytes,edit:sonic3Edit(folder,129)};
}

test('S3K header edits stay in drafts until Apply and preserve bank identity',()=>{
  const {folder,bytes,edit}=fixture();
  const original=folder.songs.get(129);
  edit.text=headerFields(edit.parse(),edit.text).tempo.set(52);
  assert.equal(original.tempo,0);
  const next=edit.apply();
  assert.equal(next.tempo,52);
  assert.equal(folder.bankAt(original,0x8005,1)[0],52);
  assert.equal(bytes[5],0);
  assert.equal(next.path,original.path);
  assert.equal(next.bankId,original.bankId);
  edit.restore();
  assert.ok(edit.dirty);
  edit.discard();
  assert.equal(edit.parse().tempo,52);
  edit.restore();
  assert.deepEqual(edit.apply().bytes,bytes);
  assert.ok(!edit.dirty && !edit.changed);
});

test('S3K edits reject relocation and roll back failed clock probes',()=>{
  const {folder,edit}=fixture();
  const previous=folder.songs.get(129);
  const initial=edit.text;
  for(const [text,pattern] of [
    [initial+'\n00',/size/],
    [initial.replace('D8','D9'),/FM table/],
    [initial.replace('0A 80','0B 80'),/track start/],
    [initial.replace('80 02 F2','F6 00 00'),/outside track/]
  ]) {
    edit.text=text;
    assert.throws(()=>edit.apply(),pattern);
    assert.equal(folder.songs.get(129),previous);
    assert.equal(edit.text,text);
  }
});

import {instructionView} from './instructions.js';
import {parseSonic3} from './sonic3.js';

test('S3K text edits preserve absolute calls, external voices and meta commands',()=>{
  const bytes=Uint8Array.of(0xd8,0x17,2,0,1,0,14,128,0,0,15,128,0,0,
    0xf2,0xef,0x81,0x82,0xff,0,32,0xf8,25,128,0xf2,0x81,8,0xf9);
  const song=parseSonic3(bytes,'probe.8000.s3k');
  const view=instructionView(song,'FM1',bytes.length);
  assert.match(view.text,/VOICE \$81, \$82/);
  assert.match(view.text,/TEMPO \$20/);
  assert.match(view.text,/CALL \$8019/);
  assert.match(view.text,/RETURN/);
  assert.deepEqual(view.assemble(view.text),bytes);
  const edited=view.assemble(view.text.replace('NOTE C0, 8','NOTE C#0, 9'));
  assert.deepEqual(edited.slice(25),Uint8Array.of(0x82,9,0xf9));
  assert.throws(()=>view.assemble(view.text.replace('NOTE C0, 8','NOTE C0')),/Keep 2 bytes/);
  assert.throws(()=>view.assemble(view.text.replace('CALL $8019','CALL $801A')),/boundary/);
});

test('S3K bad source preserves pending text and applied bytes until corrected',()=>{
  const {folder,edit}=fixture();
  const original=folder.songs.get(129);
  const view=edit.openTrack('DAC');
  view.draft=view.text.replace('REST 2','DRUM $81');
  assert.throws(()=>edit.flushTrack(),/Keep 2 bytes/);
  assert.equal(edit.openTrack('DAC'),view);
  view.draft=view.text.replace('REST 2','REV');
  assert.throws(()=>edit.apply(),/Keep 2 bytes/);
  view.draft=view.text.replace('REST 2','DAC $01');
  assert.throws(()=>edit.apply(),/Unsupported/);
  assert.equal(folder.songs.get(129),original);
  assert.equal(edit.source,view);
  view.draft=view.text.replace('REST 2','REST 3');
  assert.equal(edit.apply().bytes[11],3);
  assert.ok(!edit.dirty);
});

function layoutFixture() {
  const driver=new Uint8Array(7168);
  const bytes=Uint8Array.of(0xd8,0x17,2,0,1,0,14,128,0,0,19,128,0,0,
    0x80,2,0xf2,0xf2,0xf2,0xf8,23,128,0xf2,0x80,4,0xf9);
  const folder=sonic3Music(driver,[['01 test.8000.s3k',bytes]]);
  folder.clock=(id,hooks)=>sonic3Clock(folder.songs.get(id),{driver},hooks);
  return {folder,bytes,edit:sonic3Edit(folder,129)};
}

test('S3K inserts, relocates across tracks, deletes and restores',()=>{
  const {edit,bytes}=layoutFixture();
  let v=edit.openTrack('DAC');
  v.draft='+ REST 1\n'+v.text;
  const next=edit.apply();
  assert.equal(next.bytes.length,bytes.length);
  assert.deepEqual([...next.bytes.slice(14,19)],[128,1,128,2,242]);
  v=edit.openTrack('DAC');
  v.draft=v.text.replace('$8010','- $8010');
  edit.flushTrack();
  const fm=edit.openTrack('FM1');
  assert.match(fm.text,/\$8011  CALL \$8015/);
  fm.draft=fm.text.replace('$8015  REST','+ REST 2\n$8015  REST');
  const applied=edit.apply();
  assert.equal(applied.tracks[1].pc,0x8011);
  assert.deepEqual([...applied.bytes.slice(21)],[128,2,128,4,249]);
  edit.restore();
  assert.deepEqual(edit.apply().bytes,bytes);
});

test('S3K relocation guards capacity, missing targets and overlapping banks',()=>{
  const {edit,folder,bytes}=layoutFixture();
  const v=edit.openTrack('FM1');
  v.draft='+ REST 3\n+ REST 3\n'+v.text;
  assert.throws(()=>edit.apply(),/Need 2 more/);
  v.draft=v.text.replace('$8017  REST','- $8017  REST');
  assert.throws(()=>edit.apply(),/Missing track or branch/);
  folder.songs.set(130,folder.songs.get(129));
  v.draft='+ REST 3\n'+v.text;
  assert.throws(()=>edit.apply(),/overlapping song/);
  assert.deepEqual(folder.songs.get(129).bytes,bytes);
});
