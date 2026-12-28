import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject} from './project.js';
import {parseSong} from './driver.js';
import {probe} from './demo.js';
import {headerDraft} from './header_editor.js';
import {soundLinks,soundReferences} from './sound_links.js';

test('sound references follow explicit draft commands and their original positions',()=>{
  const text='; VOICE 1\nintro: voice 10 ; sound\n NOTE C4, 8\n PSG_ENV $02\n DRUM $81, 4\n PSG_ENV 0';
  const links=soundLinks(text,true);
  assert.deepEqual(links.map(x=>[x.line,x.path]),[[2,'fm/0A.hex'],[4,'psg/02.hex'],[5,'dac/81.hex'],[6,null]]);
  for(const link of links) assert.equal(text.slice(link.start,link.end),text.split('\n')[link.line-1]);
});

test('fixed addresses, repeated references and incomplete commands',()=>{
  const links=soundLinks('$010A  VOICE $00\n$0110 VOICE 0\n$0112 DRUM $80\n$0114 PSG_ENV $\n$0116 VOICE 256',false);
  assert.deepEqual(links.map(x=>x.command),['VOICE $00','VOICE $00']);
});

test('reverse links use the active draft and never switch the sequence view',()=>{
  const project=createProject(parseSong(probe));
  const refs=path=>soundReferences(project,path).refs;
  assert.equal(refs('psg/01.hex').at(-1).track,'PSG1');
  project.selectTrack('Header');
  const raw=project.files.get('sequence.hex');
  const draft=headerDraft(project);
  raw.draft=draft.tracks.at(-1).envelope.set(2);
  assert.equal(refs('psg/01.hex').length,0);
  assert.equal(refs('psg/02.hex')[0].track,'PSG1');
  assert.equal(project.header,true);
  raw.draft=raw.text;
  project.selectTrack('PSG1');
  project.listing.draft+='$0123 PSG_ENV 2\n$0124 PSG_ENV 3\n';
  assert.equal(refs('psg/03.hex')[0].view,'PSG1');
  assert.equal(project.listing.label,'PSG1');
});

test('DAC references distinguish drum keys and preserve command indices',()=>{
  const project=createProject(parseSong(probe));
  project.selectTrack('Source');
  project.listing.draft='VOICE 0\n DRUM $81, 8\n DRUM $82\n DRUM $81';
  assert.deepEqual(soundReferences(project,'dac/81.hex').refs.map(r=>r.index),[1,3]);
});
