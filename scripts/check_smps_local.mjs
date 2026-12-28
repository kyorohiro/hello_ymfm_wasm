// SPDX-License-Identifier: BSD-3-Clause
// Local only. Report counts, never sample data, note values or sequences.
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {parseSong, cursor, step} from '../docs/synth-smps/driver.js';
import {createYm2612} from '../docs/js/ym2612.js';
import factory from '../docs/generated/ym2612_wasm.js';
import {renderFrame} from '../docs/synth-smps/audio.js';
import {SegaPSG} from '../docs/js/segapsg.js';
import moduleFactory from '../docs/generated/segapsg_wasm.js';
import {readDAC,sampleId} from '../docs/synth-smps/dac.js';
import {readPSG} from '../docs/synth-smps/psg.js';
import {exportProject,importProject} from '../docs/synth-smps/project_zip.js';
import {readZipEntries} from '../docs/vgm_analyzer/zip_reader.js';
import {crc32} from '../docs/vgm_analyzer/stored_zip.js';
import {createProject} from '../docs/synth-smps/project.js';
import {startClock} from '../docs/synth-smps/clock.js';

const root = process.argv[2];
if (!root) throw Error('Pass the Sonic 2 final music directory.');
const files = (await readdir(root)).filter(f=>/\.sm2$/i.test(f)).sort();
assert.ok(files.length,'No SM2 files');
const totals = {files:0,tracks:0,loop:0,end:0,restore:0,branches:0,frames:0,failed:0};
const chip=await createYm2612(factory,{wasmBinary:await readFile(new URL('../docs/generated/ym2612_wasm.wasm',import.meta.url))});
const driver=await readFile(join(root,'Z80Drv_0925_Final.bin')).catch(e=>{
  if(e.code!=='ENOENT') throw e;
});
const bank=driver && readPSG(new Uint8Array(driver));
const raw=new Map();
if(driver) {
  const dir=join(root,'DAC');
  for(const name of await readdir(dir).catch(e=>{if(e.code==='ENOENT') return []; throw e;})) {
    if(sampleId(name)) raw.set(sampleId(name),await readFile(join(dir,name)));
  }
}
const dac=raw.size ? readDAC(driver,raw) : null;
let dacFiles=0,dacWrites=0;
const psg=bank && await SegaPSG.create({moduleFactory,sampleRate:chip.sampleRate(),
  moduleOptions:{wasmBinary:await readFile(new URL('../docs/generated/segapsg_wasm.wasm',import.meta.url))}});
let peak=0,writes=0,psgWrites=0,psgFiles=0;
const bases = new Map(), flags = new Set();
for (const [index,name] of files.entries()) {
  try {
    const bytes = new Uint8Array(await readFile(join(root,name)));
    let song = parseSong(bytes,name);
    const {base,voice}=song;
    const voiceBytes = base+bytes.length-voice;
    assert.ok(voiceBytes>=0 && voiceBytes%25===0,'Inconsistent voice table extent');
    bases.set(base,(bases.get(base)||0)+1);
    for (const track of song.tracks) {
      totals.tracks++;
      const c=cursor(track), seen=new Set();
      while (!c.stopped) {
        assert.ok(seen.size<100000,'Control flow limit');
        const key=JSON.stringify([c.pc,c.stack,[...c.loops].filter(([,n])=>n)]);
        if (seen.has(key)) { totals.loop++; break; }
        seen.add(key);
        const row=step(song,c);
        assert.ok(row.next<=voice,'Execution overlaps voice table');
        if (row.op>=224) flags.add(row.op);
        if (row.target!=null) {
          song.offset(row.target);
          assert.ok(row.target<voice,'Branch into voice table');
          totals.branches++;
        }
        if (row.op===0xef && track.label.startsWith('FM'))
          assert.ok(row.raw[1]<voiceBytes/25,'Voice outside table');
        if (c.stopped) totals[row.op===0xe4?'restore':'end']++;
      }
    }
    chip.reset();
    song.initialTL=driver && new Uint8Array(driver.subarray(0,4)); song.psg=bank;
    song.dac=song.tracks.some(t=>t.label==='FM6') ? null : dac;
    const project=createProject(song);
    assert.equal([...project.files.keys()].filter(path=>path.startsWith('fm/')).length,voiceBytes/25);
    for(const path of project.files.keys()) {
      project.selected=path;
      project.apply();
    }
    project.selected='sequence.hex';
    for(const track of song.tracks) {
      project.selectTrack(track.label);
      project.apply();
    }
    assert.ok(Buffer.from(project.song.bytes).equals(bytes),'SM2 edit round trip changed bytes');
    assert.deepEqual(project.song.psg,bank);
    const restored=await importProject(await readZipEntries(exportProject(project),crc32));
    assert.ok(Buffer.from(restored.song.bytes).equals(bytes),'ZIP changed SM2 bytes');
    assert.deepEqual(restored.song.psg,bank,'ZIP changed PSG bank');
    assert.deepEqual(restored.song.dac ?? null,song.dac,'ZIP changed DAC bank');
    assert.deepEqual(restored.song.initialTL,song.initialTL,'ZIP changed initial TL');
    song=restored.song;
    const before=dacWrites;
    psg?.reset();
    const clock=startClock(song,(...args)=>{ if(args[0]===0x2a) dacWrites++; else writes++; chip.writeRegister(...args); },psg ? x=>{psgWrites++;psg.write(x);} : null);
    let level=0,psgPeak=0,samples=0;
    while (!clock.ended && clock.frame<7200) {
      const {left,right,tone}=renderFrame(clock,chip,psg);

      samples+=left.length;
      if(tone) for(const x of tone) psgPeak=Math.max(psgPeak,Math.abs(x));
      for(let i=0;i<left.length;i++) level=Math.max(level,Math.abs(left[i]),Math.abs(right[i]));
    }
    assert.equal(samples,Math.round(clock.frame*chip.sampleRate()/60));
    assert.ok(Number.isFinite(level) && level>0.001,'Silent or invalid output');
    if(dacWrites>before+1) dacFiles++;
    if(song.tracks.some(t=>t.label==='FM6')) assert.equal(dacWrites,before);
    if(psgPeak>0.001) psgFiles++;
    peak=Math.max(peak,level);
    totals.frames+=clock.frame;
    totals.files++;
  } catch (error) {
    console.error('File', index+1, error.message);
    totals.failed++;
  }
}
chip.dispose();
psg?.dispose();
console.log({peak,writes,psgWrites,psgFiles,dacFiles,dacWrites});
console.log(totals, 'unique bases',bases.size,'flags',flags.size);
assert.equal(totals.failed,0);
assert.equal(totals.tracks,totals.loop+totals.end+totals.restore);
