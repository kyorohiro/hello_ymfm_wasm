// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSong} from './driver.js';
import {probe,fmProbe} from './demo.js';
import {createProject} from './project.js';
import {importProject,exportProject} from './project_zip.js';
import {readZipEntries} from '../vgm_analyzer/zip_reader.js';
import {crc32} from '../vgm_analyzer/stored_zip.js';

function open(bytes=fmProbe(),track='FM1') {
  const p=createProject(parseSong(bytes,'',0));
  p.selectTrack(track);
  return p;
}

test('fixed addresses and little-endian control flow survive mnemonic editing',()=>{
  const p=open(probe);
  const {text}=p.listing;
  assert.match(text,/CALL \$0023/);
  assert.match(text,/LOOP \$00, \$02, \$001A/);
  assert.equal(text.match(/CALL/g).length,1);
  p.listing.draft=text.replace('MOD $03','mod 4').replace('LOOP $00, $02','LOOP 0, 3');
  const next=p.apply();
  assert.equal(next.bytes[22],4);
  assert.equal(next.bytes[31],3);
  assert.equal(next.bytes[32],26);
  assert.equal(probe[22],3);
});

test('ambiguous duration, wrong size, invalid operand and address changes are atomic',()=>{
  const p=open(fmProbe([0x81,0x82,0xf2]));
  const old=p.song;
  for(const replacement of ['DURATION 4','NOTE $82, 5','NOTE $80','DRUM $81','NOTE 300','END, 1']) {
    p.listing.draft=p.listing.text.replace('NOTE C#0',replacement);
    assert.throws(()=>p.apply());
    assert.equal(p.song,old);
  }
  p.listing.draft=p.listing.text.replace('$000F','$0010');
  assert.throws(()=>p.apply(),/addresses/);
  assert.throws(()=>p.selectTrack(''),/discard/);
});

test('shared addresses, channel-specific names and independent hex comments',()=>{
  const bytes=fmProbe([0x81,1,0xf2]);
  bytes[6]=15;
  const p=createProject(parseSong(bytes,'',0));
  const file=p.files.get('sequence.hex');
  file.draft+=' ; AB CD';
  p.apply();
  p.selectTrack('DAC');
  assert.match(p.listing.text,/DRUM .*shared with FM1/);
  p.listing.draft=p.listing.text.replace('DRUM $81','REST');
  p.apply();
  assert.ok(file.text.endsWith(' ; AB CD'));
  p.selectTrack('FM1');
  assert.match(p.listing.text,/REST 1/);
});

test('ZIP restores a mnemonic draft without applying its errors',async()=>{
  const p=open();
  p.listing.draft='unfinished';
  p.selected='fm/00.hex';
  const restored=await importProject(await readZipEntries(exportProject(p),crc32));
  assert.equal(restored.listing.label,'FM1');
  assert.equal(restored.listing.draft,'unfinished');
  assert.equal(restored.selected,p.selected);
  assert.deepEqual(restored.song.bytes,fmProbe());
});

test('all 95 pitched events round trip by name in FM and PSG views',()=>{
  for(const [label,bytes] of [['FM1',fmProbe()],['PSG1',probe]]) {
    for(let op=0x81;op<=0xdf;op++) {
      const input=bytes.slice();
      const offset=label==='FM1'?17:40;
      input[offset]=op;
      const p=open(input,label);
      assert.match(p.listing.text,/NOTE [A-G]#?[0-7],/);
      assert.deepEqual(p.apply().bytes,input);
    }
  }
});

test('natural, sharp, flat and numeric notes share codes and preserve omitted durations',()=>{
  const p=open(fmProbe([0x81,0xf2]));
  const text=p.listing.text;
  for(const [name,op] of [['C0',129],['c4',177],['C#4',178],['Db4',178],['bb3',175],
    ['B3',176],['A#7',223],['$B1',177],['177',177]]) {
    p.listing.draft=text.replace('NOTE C0','NOTE '+name);
    assert.equal(p.apply().bytes[15],op);
    assert.equal(p.song.bytes[16],0xf2);
  }
  for(const name of ['Cb0','B7','C8','H4','C##4','D','']) {
    p.listing.draft=text.replace('NOTE C0','NOTE '+name);
    assert.throws(()=>p.apply(),/Line 1/);
  }
});

test('DAC events stay numeric even when a track shares FM bytes',()=>{
  const bytes=fmProbe([0x81,1,0xf2]);
  bytes[6]=15;
  const p=open(bytes,'DAC');
  assert.match(p.listing.text,/DRUM \$81/);
  p.listing.draft=p.listing.text.replace('$81','C0');
  assert.throws(()=>p.apply(),/Line 1/);
});
