// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readZipEntries} from '../vgm_analyzer/zip_reader.js';
import {crc32} from '../vgm_analyzer/stored_zip.js';
import {fmProbe} from './demo.js';
import {parseSong} from './driver.js';
import {createProject} from './project.js';
import {exportProject,importProject} from './project_zip.js';

function fixture() {
  const song=parseSong(fmProbe());
  song.initialTL=Uint8Array.of(1,2,3,4);
  song.psg={periods:Array(70).fill(100),envelopes:[null,...Array.from({length:13},()=>Uint8Array.of(1))]};
  song.dac=new Map();
  for(let k=129;k<=145;k++) {
    const id=k===129 ? 129 : 130;
    song.dac.set(k,{id,delay:4,pcm:Uint8Array.of(id)});
  }
  return createProject(song);
}
function apply(p,path,text) {
  p.selected=path;
  p.files.get(path).draft=text;
  p.apply();
}
const entries=p=>readZipEntries(exportProject(p),crc32);

test('project ZIP keeps edits, unassigned samples, comments and invalid drafts separate',async()=>{
  const p=fixture();
  apply(p,'psg/01.hex','02 04 ; test');
  apply(p,'dac/81.hex','82 09');
  p.files.get(p.selected).draft='??';
  const items=await entries(p);
  assert.ok(!items.some(item=>item.path.endsWith('.bin')));
  const copy=await importProject(items);
  assert.equal(copy.selected,'dac/81.hex');
  assert.equal(copy.files.get(copy.selected).draft,'??');
  assert.equal(copy.files.get('psg/01.hex').text,'02 04 ; test');
  assert.deepEqual(copy.song.psg,p.song.psg);
  assert.deepEqual(copy.song.dac,p.song.dac);
  assert.deepEqual(copy.song.initialTL,p.song.initialTL);
  assert.deepEqual(exportProject(copy),exportProject(p));
  apply(copy,'dac/81.hex','81 02');
  assert.equal(copy.song.dac.get(129).pcm[0],129);
});

test('an FM-only project keeps its base and needs no external files',async()=>{
  const bytes=fmProbe();
  for(const i of [1,7,11]) bytes[i]=0x40;
  const copy=await importProject(await entries(createProject(parseSong(bytes,'',0x4000))));
  assert.equal(copy.song.base,0x4000);
  assert.deepEqual(copy.song.bytes,bytes);
  assert.equal(copy.files.size,2);
});

test('reject incomplete, duplicate and invalid project entries before import',async()=>{
  const items=await entries(fixture());
  await assert.rejects(importProject([...items,items[0]]),/Duplicate/);
  await assert.rejects(importProject(items.filter(e=>e.path!=='samples/81.pcm')),/Missing/);
  const replace=(path,value)=>items.map(e=>e.path===path ? {path,read:()=>new TextEncoder().encode(value)} : e);
  await assert.rejects(importProject(replace('fm/00.hex','01')),/25 bytes/);
  await assert.rejects(importProject(replace('dac/81.hex','83 02')),/assignment/);
  await assert.rejects(importProject(replace('psg/01.hex','80')),/envelope/);
  await assert.rejects(importProject(replace('smps-project.json','{}')),/version/);
});
