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
