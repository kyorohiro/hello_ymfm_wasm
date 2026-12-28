// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSong,decode} from './driver.js';
import {probe,fmProbe} from './demo.js';
import {createProject} from './project.js';
import {importProject,exportProject} from './project_zip.js';
import {readZipEntries} from '../vgm_analyzer/zip_reader.js';
import {crc32} from '../vgm_analyzer/stored_zip.js';

function open(bytes=fmProbe(),base=0) {
  const project=createProject(parseSong(bytes,'',base));
  project.selectTrack('Source');
  return project;
}
function assemble(p,text) {
  p.listing.draft=text;
  return p.apply();
}

test('relocate calls, loop targets and later PSG entries and remove the insertion',()=>{
  const p=open(probe);
  const text=p.listing.text;
  const song=assemble(p,text.replace('FM1:', 'FM1: HOLD\n'));
  assert.equal(song.tracks[1].pc,21);
  assert.equal(song.tracks[2].pc,39);
  assert.equal(decode(song,27).target,36);
  assert.equal(decode(song,30).target,27);
  assert.equal(song.voice,0);
  assert.deepEqual(assemble(p,text).bytes,probe);
});

test('a shared target moves once even when called from two tracks',()=>{
  const p=open();
  const text='DAC: CALL hit\nEND\nFM1: CALL hit\nEND\nhit: REST 4\nRETURN';
  const song=assemble(p,text.replace('FM1:', 'FM1: HOLD\n'));
  assert.equal(decode(song,14).target,23);
  assert.equal(decode(song,19).target,23);
  assert.equal(song.voice,26);
  p.selectTrack('DAC');
  assert.match(p.listing.text,/shared with FM1/);
});

test('nonzero base, FM voice draft, labels, comments and ZIP restore after resizing',async()=>{
  const bytes=fmProbe();
  for(const i of [1,7,11]) bytes[i]=0x40;
  const p=open(bytes,0x4000);
  const voice=p.files.get('fm/00.hex');
  voice.draft=voice.text.replace(/^07/,'03');
  const text=p.listing.text.replace('FM1:', 'FM1: JUMP intro\nintro: ; my voice');
  const song=assemble(p,text);
  assert.equal(decode(song,0x400f).target,0x4012);
  assert.equal(song.voice,0x4017);
  p.selected='fm/00.hex';
  assert.equal(p.apply().bytes[23],3);
  p.selectTrack('FM1');
  const restored=await importProject(await readZipEntries(exportProject(p),crc32));
  restored.selectTrack('Source');
  assert.equal(restored.listing.text,text);
  assert.deepEqual(restored.song.bytes,p.song.bytes);
});

test('invalid source cannot partially overwrite the project',()=>{
  const p=open(), original=p.song;
  for(const bad of ['JUMP missing','JUMP $000F','x: END\nx: END','DATA 1','NOTE $81\nDURATION 1','DRUM $81','END\nDATA '+('0 '.repeat(65536))]) {
    assert.throws(()=>assemble(p,'DAC: END\nFM1: '+bad+'\nEND'));
    assert.equal(p.song,original);
  }
  assert.throws(()=>assemble(p,'DAC: END'),/FM1/);
});
