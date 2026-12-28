// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createTemplate} from './templates.js';
import {exportProject,importProject} from './project_zip.js';
import {readZipEntries} from '../vgm_analyzer/zip_reader.js';
import {crc32} from '../vgm_analyzer/stored_zip.js';
import {startClock,advance} from './clock.js';

for(const kind of ['empty','lanterns']) {
  test(kind+' is self-contained after a Project ZIP round trip',async()=>{
    const p=createTemplate(kind);
    const restored=await importProject(await readZipEntries(exportProject(p),crc32));
    assert.equal(restored.listing.draft,p.listing.text);
    assert.deepEqual(restored.song.bytes,p.song.bytes);
    assert.deepEqual(restored.song.psg,p.song.psg);
    assert.ok(restored.song.psg.periods.every(v=>v>0 && v<=1023));
    assert.equal(restored.song.psg.periods[21],254); // A1 in the template = 440 Hz
    assert.deepEqual(restored.song.dac,p.song.dac);
    assert.equal(restored.samples.size,3);
    assert.equal(restored.files.size,1+3+13+17);
    for(const data of restored.samples.values()) {
      assert.equal(data[0],128);
      assert.equal(data.at(-1),128);
      assert.ok(data.some(x=>x>128));
      assert.ok(data.some(x=>x<128));
    }
    const clock=startClock(restored.song,()=>{},()=>{});
    const events=new Set();
    while(!clock.ended && clock.frame<600) {
      advance(clock);
      for(const t of clock.tracks) {
        if(t.lastFrame===clock.frame && ['NOTE','DRUM'].includes(t.last.name)) events.add(t.label);
      }
    }
    assert.ok(clock.ended);
    assert.equal(events.size,kind==='empty'?0:4);
    assert.equal(new Set(clock.tracks.map(t=>t.lastFrame)).size,1);
  });
}

test('empty template accepts new notes and drum events without affecting other projects',()=>{
  const p=createTemplate('empty'), other=createTemplate('empty');
  p.listing.draft=p.listing.text.replace('VOICE $00','VOICE $00\n    NOTE C4, 12')
    .replace('PSG_ENV $01','PSG_ENV $01\n    NOTE C2, 12')
    .replace('DAC:', 'DAC: DRUM $82, 12');
  const clock=startClock(p.apply(),()=>{},()=>{});
  while(!clock.ticks && clock.frame<5) advance(clock);
  assert.equal(clock.dac.event,0x82);
  assert.equal(clock.tracks[1].fm.key,true);
  assert.equal(clock.tracks[3].psg.key,true);
  assert.notEqual(p.samples.get(129),other.samples.get(129));
  assert.notEqual(p.song.psg.envelopes[1],other.song.psg.envelopes[1]);
  assert.doesNotMatch(other.listing.text,/NOTE |DRUM /);
});
