// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {fmProbe,probe} from './demo.js';
import {parseSong} from './driver.js';
import {createProject} from './project.js';
import {readVoice} from './fm.js';

function edit(project,path,text) {
  project.selected=path;
  project.files.get(path).draft=text;
  return project.apply();
}

test('FM and tempo edits compose without changing the input',()=>{
  const original=parseSong(fmProbe()), p=createProject(original);
  const voice=p.files.get('fm/00.hex').text;
  edit(p,'fm/00.hex',voice.replace(/^07/,'04'));
  edit(p,'sequence.hex',p.files.get('sequence.hex').text.replace('01 80','01 60'));
  assert.equal(p.song.tempo,96);
  assert.equal(readVoice(p.song,0)[0],4);
  assert.deepEqual(original.bytes,fmProbe());
});

test('invalid drafts preserve the applied version',()=>{
  const p=createProject(parseSong(fmProbe()));
  const file=p.files.get('sequence.hex'), text=file.text, song=p.song;
  for(const draft of ['ZZ',text+'\n00',text.replace(/^../,'00'),text.replace('0F 00','14 00')]) {
    assert.throws(()=>edit(p,'sequence.hex',draft));
    assert.equal(file.text,text);
    assert.equal(p.song,song);
  }
  assert.equal(createProject(parseSong(probe)).files.size,1);
});

test('PSG and DAC edits isolate songs and retain access to the original sample pool',()=>{
  const original=parseSong(fmProbe());
  const pcm=Uint8Array.of(128);
  original.psg={envelopes:[null,Uint8Array.of(1)]};
  original.dac=new Map([[129,{id:129,delay:4,pcm}],[130,{id:130,delay:5,pcm:Uint8Array.of(0)}]]);
  const p=createProject(original);
  edit(p,'psg/01.hex','02 03');
  assert.throws(()=>edit(p,'psg/01.hex','80'));
  edit(p,'dac/81.hex','82 06');
  assert.equal(p.song.dac.get(129).pcm,original.dac.get(130).pcm);
  assert.throws(()=>edit(p,'dac/81.hex','83 01'));
  assert.throws(()=>edit(p,'dac/81.hex','81 00'));
  edit(p,'dac/82.hex','81 07');
  assert.equal(p.song.dac.get(130).pcm,pcm);
  assert.equal(original.dac.get(129).delay,4);
  assert.deepEqual([...p.song.psg.envelopes[1]],[2,3]);
  assert.deepEqual([...original.psg.envelopes[1]],[1]);
});
