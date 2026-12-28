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

test('new track entries relocate shared code and preserve PSG header bytes',()=>{
  const p=open(probe);
  const before=p.listing.text;
  assert.equal(p.addTrack('FM'),'FM2');
  assert.equal(p.addTrack('PSG'),'PSG2');
  assert.deepEqual(p.song.tracks.map(t=>t.label),['DAC','FM1','FM2','PSG1','PSG2']);
  assert.equal(p.song.tracks[3].envelope,1);
  assert.equal(p.song.tracks[3].volume,2);
  assert.equal(p.song.tracks[3].pc,48);
  assert.equal(decode(p.song,36).target,45);
  assert.equal(decode(p.song,39).target,36);
  assert.ok(p.listing.text.startsWith(before));
  for(const t of [p.song.tracks[2],p.song.tracks[4]]) assert.equal(decode(p.song,t.pc).name,'END');
});

test('duplicate voice survives header growth, edits, references and ZIP reopen',async()=>{
  const p=open();
  p.selected='fm/00.hex';
  p.duplicateVoice();
  assert.equal(p.selected,'fm/01.hex');
  const voice=p.files.get(p.selected);
  voice.draft=voice.text.replace(/^07/,'03');
  p.addTrack('FM');
  p.selected='fm/01.hex';
  p.apply();
  assert.equal(p.song.bytes[p.song.voice+25],3);
  assert.equal(p.song.bytes[p.song.voice],7);
  p.selected='sequence.hex';
  assemble(p,p.source.replace('FM2:\n    VOICE $00','FM2:\n    VOICE $01'));
  p.selected='fm/01.hex';
  assert.throws(()=>p.removeVoice(),/FM2 uses/);
  const restored=await importProject(await readZipEntries(exportProject(p),crc32));
  assert.deepEqual(restored.song.bytes,p.song.bytes);
  restored.selected='sequence.hex';
  assemble(restored,restored.source.replace('VOICE $01','VOICE $00'));
  restored.selected='fm/01.hex';
  restored.removeVoice();
  assert.equal(restored.song.bytes.length,restored.song.voice+25);
  assert.equal(restored.files.has('fm/01.hex'),false);
  assert.throws(()=>restored.removeVoice(),/last extra/);
});

test('track limits, draft and DAC guards leave project intact',()=>{
  const p=open();
  p.listing.draft+=' ; pending';
  assert.throws(()=>p.addTrack('FM'),/draft/);
  p.listing.draft=p.listing.text;
  for(let i=2;i<=5;i++) p.addTrack('FM');
  p.song.dac=new Map();
  assert.throws(()=>p.addTrack('FM'),/replaces DAC/);
  p.song.dac=null;
  p.addTrack('FM');
  for(let i=1;i<=3;i++) p.addTrack('PSG');
  const song=p.song;
  assert.throws(()=>p.addTrack('PSG'),/slot/);
  assert.throws(()=>p.addTrack('FM'),/slot/);
  assert.equal(song,p.song);
});

test('removing trailing tracks restores headers, pointers and bank bytes',()=>{
  for(const bytes of [probe,fmProbe()]) {
    const p=open(bytes);
    p.addTrack('FM');
    const label=p.addTrack('PSG');
    p.removeTrack('FM2');
    assert.ok(!p.listing.text.includes('FM2:'));
    p.removeTrack(label);
    assert.deepEqual(p.song.bytes,bytes);
  }
});

test('shared entries keep their callers, even after reusing the removed slot',async()=>{
  const p=open();
  p.addTrack('FM');
  assemble(p,'DAC: END\nFM1: CALL FM2 ; FM2 stays shared\nEND\nSHARED_FM2:\nFM2: REST 4\nRETURN');
  const file=p.files.get('fm/00.hex');
  file.draft+=' ; pending';
  p.removeTrack('FM2');
  assert.match(p.listing.text,/CALL SHARED_FM2_ ; FM2 stays shared/);
  assert.match(p.listing.text,/SHARED_FM2_: REST 4/);
  p.addTrack('FM');
  const restored=await importProject(await readZipEntries(exportProject(p),crc32));
  const song=restored.song;
  assert.equal(decode(song,decode(song,song.tracks[1].pc).target).name,'REST');
  assert.equal(decode(song,song.tracks[2].pc).name,'VOICE');
  assert.equal(restored.files.get('fm/00.hex').draft,file.draft);
});

test('removal follows control flow through shared tails and preserves unrelated DATA',()=>{
  const p=open();
  p.addTrack('PSG');
  assemble(p,'DAC: END\nFM1: JUMP tail\nPSG1: PSG_ENV $01\nREST 4\ntail: REST 8\nEND\nDATA $12, $34');
  p.removeTrack('PSG1');
  assert.doesNotMatch(p.listing.text,/PSG_ENV|REST 4/);
  assert.match(p.listing.text,/tail: REST 8\nEND\nDATA \$12, \$34/);
  assert.equal(decode(p.song,decode(p.song,p.song.tracks[1].pc).target).raw[1],8);
});

test('removal rejects pending drafts, renumbering, DAC and the last track atomically',()=>{
  const p=open();
  p.addTrack('FM');
  const before=p.song;
  p.listing.draft+=' ; pending';
  assert.throws(()=>p.removeTrack('FM2'),/Apply/);
  p.listing.draft=p.listing.text;
  assert.throws(()=>p.removeTrack('FM1'),/last/);
  assert.throws(()=>p.removeTrack('DAC'),/FM or PSG/);
  assert.equal(p.song,before);
  const single=open(Uint8Array.of(0,0,0,1,1,128,12,0,0,0,0,0,0xf2));
  assert.throws(()=>single.removeTrack('PSG1'),/at least one/);
});
