// SPDX-License-Identifier: BSD-3-Clause
// Optional local verification. Only print aggregate counts.
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {parseEffect,effectBank} from '../docs/synth-smps/sfx.js';
import {reachable} from '../docs/synth-smps/instructions.js';
import {readZipEntries} from '../docs/vgm_analyzer/zip_reader.js';
import {crc32} from '../docs/vgm_analyzer/stored_zip.js';

const [, ,folder,path]=process.argv;
if(!folder) throw Error('Pass SFX_Final and optionally a local final ROM or single-ROM ZIP.');
let rom;
if(path) {
  rom=await readFile(path);
  if(/\.zip$/i.test(path)) {
    const entries=await readZipEntries(rom,crc32);
    assert.equal(entries.length,1);
    rom=await entries[0].read();
  }
  assert.equal(rom.length,1048576);
}
const files=(await readdir(folder)).filter(n=>/^[a-f][\da-f]\.sfx$/i.test(n));
assert.equal(files.length,81);
const effects=await Promise.all(files.map(async name=>parseEffect(await readFile(join(folder,name)),name)));
const bank=effectBank(effects);
const totals={effects:effects.length,romMatches:0,tracks:0,externalEntries:0,externalBanks:0,slots:{},ends:0};
for(const effect of effects) {
  if(rom) {
    const ptr=0xfee91+2*(parseInt(effect.name,16)-160);
    assert.equal(effect.base,rom[ptr]|rom[ptr+1]<<8);
    assert.ok(effect.bytes.every((b,i)=>rom[0xf0000+effect.base+i]===b));
    totals.romMatches++;
  }
  if(effect.tracks.some(t=>t.label.startsWith('FM')) && effect.voice && bank.regionAt(effect.voice)!==effect) totals.externalBanks++;
  for(const track of effect.tracks) {
    totals.tracks++;
    if(bank.regionAt(track.pc)!==effect) totals.externalEntries++;
    totals.slots[track.label]=(totals.slots[track.label]??0)+1;
    const rows=reachable(bank,track,65536);
    if([...rows.values()].some(r=>r.op===0xf2)) totals.ends++;
  }
}
console.log(totals);
