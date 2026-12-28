// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {flags,parseSong} from './driver.js';
import {guide,lineGuide} from './guide.js';
import {createProject} from './project.js';
import {probe} from './demo.js';
import {advance,startClock} from './clock.js';

test('every decoded command has a guide in Source and track views',()=>{
  for(const raw of [...flags.map(([name])=>name),'NOTE','REST','DRUM','DATA','DURATION']) {
    const name=raw.replaceAll(' ','_');
    assert.ok(guide[name]);
    assert.ok(lineGuide('intro: '+name.toLowerCase()+' ; note',true).startsWith(name+' ·'));
    assert.ok(lineGuide('$AAFF  '+name,false).startsWith(name+' ·'));
  }
  assert.match(lineGuide('LOOP 0, 4, intro',true),/label/);
  assert.match(lineGuide('$000F CALL $0020',false),/address/);
  assert.equal(lineGuide('; NOTE',true),'');
});

test('map the actual instruction after labels, comments, relocation and CALL',()=>{
  const p=createProject(parseSong(probe));
  p.selectTrack('Source');
  const view=p.listing;
  const text=view.text;
  assert.equal(view.linesByPC.get(p.song.tracks[1].pc),text.split('\n').findIndex(x=>x.includes('MOD '))+1);
  view.draft=text.replace('FM1:', 'FM1: HOLD\n; extra line');
  p.apply();
  const clock=startClock(p.song);
  advance(clock);
  const note=clock.tracks[1].last;
  assert.equal(note.name,'NOTE');
  const line=view.linesByPC.get(note.pc);
  assert.match(view.text.split('\n')[line-1],/NOTE/);
  p.selectTrack('FM1');
  assert.match(p.listing.text.split('\n')[p.listing.linesByPC.get(note.pc)-1],/NOTE/);
  p.selectTrack('Source');
  assert.equal(p.listing.linesByPC.get(note.pc),line);
});
