// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {drumDraft} from './dac_editor.js';
import {startDrum,renderDrum} from './audio.js';
import {dacCycles,dacClock} from './dac.js';
import {createProject} from './project.js';
import {fmProbe} from './demo.js';
import {parseSong} from './driver.js';

const pcm=Uint8Array.from({length:500},(_,i)=>i%256);
const samples=new Map([[129,pcm],[130,pcm.slice(0,15)]]);

test('drum draft patches only the ID and delay, rejects missing samples and zero delay',()=>{
  const draft=drumDraft('81 ; 80\n  0a',samples);
  assert.equal(draft.change(130,10),'82 ; 80\n  0a');
  assert.equal(draft.change(130,255),'82 ; 80\n  FF');
  assert.equal(draft.sample.pcm,samples.get(130));
  for(const delay of [0,256,1.5]) assert.throws(()=>draft.change(129,delay));
  assert.throws(()=>draft.change(131,1));
  assert.equal(draft.sample.delay,255);
  assert.equal(draft.sample.id,130);
  for(const text of ['81','81 00','81 01 02','83 01']) assert.throws(()=>drumDraft(text,samples));
});

test('apply changes one drum without changing another mapping to the same sample',()=>{
  const song=parseSong(fmProbe());
  const sample={id:129,delay:3,pcm};
  song.dac=new Map([[129,sample],[130,sample]]);
  const project=createProject(song,samples);
  project.selected='dac/81.hex';
  const file=project.files.get(project.selected);
  file.draft=drumDraft(file.text,samples).change(130,5);
  assert.equal(project.song.dac.get(129),sample);
  assert.equal(project.apply().dac.get(129).pcm,samples.get(130));
  assert.equal(project.song.dac.get(130),sample);
  assert.equal(song.dac.get(129),sample);
});

test('solo playback sends the PCM bytes once at the selected uninterrupted rate',()=>{
  const rate=53267;
  for(const delay of [1,16,255]) {
    const written=[];
    let time=0;
    const clock=startDrum(145,{pcm,delay},(address,value)=>{
      if(address===0x2a) written.push([time,value]);
    });
    const buffer=new Float32Array(1000);
    const chip={sampleRate:()=>rate,generateStereoView(n){
      time+=n;
      return {left:buffer,right:buffer};
    }};
    while(!clock.ended && time<rate) renderDrum(clock,chip);
    assert.ok(clock.ended);
    assert.deepEqual(written.slice(1),Array.from(pcm,(value,i)=>
      [Math.ceil(i*rate*dacCycles(delay)/dacClock),value]));
  }
});

test('waveform audition starts at the requested byte without modifying the mapping',()=>{
  const sample={pcm,delay:10}, writes=[];
  const start=offset=>startDrum(129,sample,(r,v)=>{if(r===0x2a) writes.push(v);},offset);
  for(const invalid of [-1,0.5,pcm.length]) assert.throws(()=>start(invalid),/offset/);
  const clock=start(495);
  const buffer=new Float32Array(1000);
  renderDrum(clock,{sampleRate:()=>53267,generateStereoView:()=>({left:buffer,right:buffer})});
  assert.deepEqual(writes,[128,...pcm.slice(495)]);
  assert.ok(clock.ended);
  assert.equal(start().dac.index,0);
  assert.equal(sample.pcm,pcm);
});
