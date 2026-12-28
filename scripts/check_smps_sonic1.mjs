// SPDX-License-Identifier: BSD-3-Clause
// Aggregate structural checks only. No game bytes are written to disk.
import assert from 'node:assert/strict';
import {openCollection} from '../docs/synth-smps/collection.js';
import {createProject} from '../docs/synth-smps/project.js';
import {exportProject,importProject} from '../docs/synth-smps/project_zip.js';
import {readZipEntries} from '../docs/vgm_analyzer/zip_reader.js';
import {crc32} from '../docs/vgm_analyzer/stored_zip.js';
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {parseSonic1,cursor,step} from '../docs/synth-smps/driver.js';
import {reachable} from '../docs/synth-smps/instructions.js';

import {startClock,advance} from '../docs/synth-smps/clock.js';

import {sonic1Banks} from '../docs/synth-smps/sonic1_banks.js';
import {advanceDACIdle,renderDAC} from '../docs/synth-smps/dac.js';

const dir=process.argv[2];
if(!dir) throw Error('Pass the Sonic 1 retail folder.');
const files=(await readdir(dir)).filter(name=>/\.smp$/i.test(name));
if(!files.length) throw Error('No SMP files.');
const assets=new Map();
for(const path of ['PSG.lst','Z80Drv.bin','DAC/DAC_81.bin','DAC/DAC_82.bin','DAC/DAC_83.bin']) {
  const bytes=await readFile(join(dir,path)).catch(e=>{if(e.code!=='ENOENT') throw e;});
  if(bytes) assets.set(path.toLowerCase(),{size:bytes.length,arrayBuffer:()=>bytes});
}
const banks=await sonic1Banks(assets);
const group=await openCollection(files.map(path=>({path,...banks,read:()=>readFile(join(dir,path))})),undefined,'sonic1');
const active=(group.songs.find(s=>s.project.song.tracks.some(t=>t.label==='FM6'))??group.songs.at(-1)).project;
const restored=await importProject(await readZipEntries(exportProject(active),crc32));
assert.equal(restored.folder,active.folder);
assert.equal(restored.collection.entries.length,files.length);
for(const [i,entry] of restored.collection.entries.entries()) {
  assert.equal(entry.profile,'sonic1');
  assert.equal(entry.psg,restored.song.psg);
  assert.equal(entry.dac,entry.project.song.tracks.some(t=>t.label==='FM6')?undefined:restored.collection.owner.song.dac);
  assert.ok(Buffer.from(entry.project.song.bytes).equals(await readFile(join(dir,files[i]))));
}
const empty={left:new Float32Array(735),right:new Float32Array(735)};
const chip={generateStereoView:()=>empty};
const counts={outOfTable:{},collectionRoundTrips:restored.collection.entries.length,roundTrips:0,psgWrites:0,skipped:0,dacBytes:0,files:files.length,tracks:0,ended:0,repeated:0,jumps:0,calls:0,loops:0,frames:0,fmPitchWrites:0,fmKeyOffModWrites:0,fmKeyOns:0,voices:0};
for(const file of files) {
  try {
    const song=parseSonic1(await readFile(join(dir,file)));
    Object.assign(song,banks);
    if(song.tracks.some(t=>t.label==='FM6')) delete song.dac;
    const project=createProject(song);
    project.selectTrack('Source');
    const rebuilt=project.apply();
    assert.ok(Buffer.from(rebuilt.bytes).equals(song.bytes),'Source mismatch');
    const saved=await importProject(await readZipEntries(exportProject(project),crc32));
    assert.ok(Buffer.from(saved.song.bytes).equals(song.bytes),'ZIP mismatch');
    counts.roundTrips++;
    const before=counts.fmKeyOns;
    const channels=new Map();
    let clock;
    clock=startClock(saved.song,(reg,value,port)=>{
      if(reg===0x2a && clock?.frame) counts.dacBytes++;
      if(reg>=0xa0 && reg<=0xa2) {
        counts.fmPitchWrites++;
        const track=channels.get(port*3+reg-0xa0);
        if(track && !track.fm.key && track.lastFrame!==clock.frame) counts.fmKeyOffModWrites++;
      }
      if(reg===0x28 && (value&240)) counts.fmKeyOns++;
      if(reg>=0xb0 && reg<=0xb2) counts.voices++;
    },banks.psg?()=>counts.psgWrites++:null);
    for(const track of clock.tracks) if(track.fm) channels.set(track.fm.channel,track);
    const previous=new Map();
    while(!clock.ended && clock.frame<7200) {
      advance(clock);
      for(const track of clock.tracks) {
        const p=track.psg;
        if(!p?.outOfTable || previous.get(p)===p.outOfTable) continue;
        previous.set(p,p.outOfTable);
        const key=track.label+' / '+p.pitchIndex;
        counts.outOfTable[key]=(counts.outOfTable[key]??0)+1;
      }
      if(clock.dac?.active) renderDAC(clock.dac,chip,735,44100);
      else if(clock.dac) advanceDACIdle(clock.dac,735,44100);
    }
    for(const t of clock.tracks) counts.skipped+=t.psg?.skipped??0;
    counts.frames+=clock.frame;
    if(counts.fmKeyOns===before) throw Error('No FM key on');
    for(const track of song.tracks) {
      counts.tracks++;
      const rows=reachable(song,track,song.voice||song.bytes.length);
      for(const {op} of rows.values()) {
        if(op===0xf6) counts.jumps++;
        if(op===0xf7) counts.loops++;
        if(op===0xf8) counts.calls++;
      }
      const state=cursor(track),seen=new Set();
      while(!state.stopped) {
        const key=JSON.stringify([state.pc,state.stack,[...state.loops]]);
        if(seen.has(key)) break;
        if(seen.size>=100000) throw Error('Control flow limit');
        seen.add(key);
        step(song,state);
      }
      if(state.stopped) counts.ended++;
      else counts.repeated++;
    }
  } catch(error) {
    console.error(file,error.message);
    process.exitCode=1;
  }
}
console.log(counts);
if(process.argv.includes('--check-retail')) {
  assert.equal(counts.files,19);
  assert.equal(counts.frames,83535);
  assert.deepEqual(counts.outOfTable,{
    'PSG3 / 70':16,'PSG3 / 75':3,
    'PSG1 / 125':4,'PSG1 / 126':4,'PSG1 / 127':4
  });
  assert.equal(counts.skipped,0);
  assert.equal(counts.psgWrites,101394);
  assert.equal(counts.fmPitchWrites,70922);
  assert.equal(counts.fmKeyOffModWrites,19367);
  assert.equal(counts.fmKeyOns,16863);
}
