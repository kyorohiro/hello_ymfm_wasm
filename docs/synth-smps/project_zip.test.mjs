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
  await assert.rejects(importProject(replace('tables/fm/00.hex','01')),/25 bytes/);
  await assert.rejects(importProject(replace('tables/dac/81.hex','83 02')),/assignment/);
  await assert.rejects(importProject(replace('tables/psg/01.hex','80')),/envelope/);
  await assert.rejects(importProject(replace('smps-project.json','{}')),/version/);
});

import {changeDocuments} from './workspace.js';
import {prepareBank} from './sfx.js';

test('project ZIP preserves nested user files, empty folders and SFX playback data',async()=>{
  const p=fixture();
  p.documents=new Map([['音色',null],['音色/empty',null],['音色/00.hex','my draft']]);
  p.effects=prepareBank([{name:'test.sfx',bytes:Uint8Array.of(0,0,1,1,128,5,10,0,0,2,0xf2)}]);
  const copy=await importProject(await entries(p));
  assert.deepEqual(copy.documents,p.documents);
  assert.equal(copy.effects.bank.regionAt(10).name,'test.sfx');
  assert.deepEqual(copy.effects.effects[0].bytes,p.effects.effects[0].bytes);
});

test('folders copy and move atomically, keeping driver slots and children safe',()=>{
  const docs=new Map([['a',null],['a/b',null],['a/b/c','test']]);
  const copy=changeDocuments(docs,'a','copy',true);
  const moved=changeDocuments(copy,'copy/b','new');
  assert.equal(moved.get('new/c'),'test');
  assert.equal(moved.get('a/b/c'),'test');
  assert.equal(moved.has('copy/b'),false);
  assert.deepEqual(changeDocuments(changeDocuments(moved,'copy',null),'new',null),docs);
  for(const path of ['a/b/d','a','index.js','missing/file','../foo','/test','fm'])
    assert.throws(()=>changeDocuments(docs,'a',path));
});

test('folder layout and legacy flat ZIP restore identical driver slots',async()=>{
  const project=fixture();
  const items=await entries(project);
  for(const path of ['sequences/sequence.hex','tables/fm/00.hex','tables/psg/01.hex','tables/dac/81.hex'])
    assert.ok(items.some(item=>item.path===path),path);
  const legacy=items.map(item=>({...item,path:item.path.replace(/^(sequences|tables)\//,'')}));
  const meta=legacy.find(item=>item.path==='smps-project.json');
  const data=JSON.parse(new TextDecoder().decode(await meta.read()));
  data.version='tetorica-smps-sonic2-1';
  data.selected='sequence.hex';
  meta.read=()=>new TextEncoder().encode(JSON.stringify(data));
  const restored=await importProject(legacy);
  assert.deepEqual(restored.song.bytes,project.song.bytes);
  assert.deepEqual([...restored.files.keys()],[...project.files.keys()]);
});

import {openCollection} from './collection.js';

test('folder projects keep song names and private FM banks with one shared driver and round-trip drafts',async()=>{
  const {song}=fixture();
  const game=await openCollection(['A/Title.sm2','B/Title.sm2','2-01 日本語.sm2'].map((path,i)=>({
    path,read:()=>song.bytes,psg:song.psg,dac:song.dac,musicId:0x81+i
  })));
  const [a,b,c]=game.songs.map(s=>s.project);
  assert.equal(b.folder,'songs/Title (2)');
  assert.equal(c.folder,'songs/2-01 日本語');
  a.code='// shared';
  c.documents=new Map([['test.txt','shared']]);
  apply(a,'psg/01.hex','02 05');
  apply(b,'dac/81.hex','82 03');
  assert.equal(c.song.psg.envelopes[1][1],5);
  assert.equal(a.song.dac.get(129).delay,3);
  a.files.get('fm/00.hex').draft='local';
  b.files.get('psg/01.hex').draft='shared';
  assert.notEqual(c.files.get('fm/00.hex').draft,'local');
  c.listing.draft+='\n; draft';
  const items=await entries(c);
  assert.equal(items.filter(e=>e.path==='tables/psg/01.hex').length,1);
  assert.ok(items.some(e=>e.path==='songs/Title/fm/00.hex'));
  const copy=await importProject(items);
  assert.equal(copy.folder,c.folder);
  assert.equal(copy.listing.draft,c.listing.draft);
  assert.equal(copy.song.musicId,0x83);
  const first=copy.collection.songs[0].project;
  assert.equal(first.files.get('fm/00.hex').draft,'local');
  assert.equal(copy.files.get('psg/01.hex').draft,'shared');
  assert.equal(first.documents.get('test.txt'),'shared');
  assert.equal(copy.code,a.code);
  apply(copy,'dac/81.hex','81 02');
  assert.equal(first.song.dac.get(129).delay,2);
});

test('single Sonic 2 ZIP preserves high PSG dividers and effect priorities',async()=>{
  const p=fixture();
  p.song.psg.overflow=Array.from({length:10},(_,i)=>65535-i);
  p.song.psg.sfxPriority=Uint8Array.from({length:81},(_,i)=>80-i);
  const copy=await importProject(await entries(p));
  assert.deepEqual(copy.song.psg,p.song.psg);
  p.song.psg.overflow.pop();
  await assert.rejects(importProject(await entries(p)),/Invalid PSG/);
});
