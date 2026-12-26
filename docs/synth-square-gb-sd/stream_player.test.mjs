// SPDX-License-Identifier: BSD-3-Clause
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compileProject,newProject,runProject} from './project/files.js';
import {streamApu} from './driver/apu.js';
import {streamPlayer,streamGbs} from './stream_player.js';

const path='/sequences/main.seq';
for(const profile of ['ffa','ffl2','ffl1','ffl3'])test(profile+' stream matches window through END',()=>{
  const fs=newProject(profile),{track,programs}=compileProject(fs,path);
  const {trace}=runProject(fs,path,30),next=streamApu(null,track,profile,programs);
  for(let i=0;i<trace.frames.length-1;i++){
    const tick=next();
    assert.equal(tick.sample,trace.frames[i]);
    assert.deepEqual(tick.words,Array.from(trace.words.subarray(trace.offsets[i],trace.offsets[i+1])));
    if(tick.done)return;
  }
  assert.fail('Template did not end');
});

test('loop continues beyond 120 seconds and 10000 PLAY calls without INIT',()=>{
  const fs=newProject();
  fs.writeText(path,fs.get(path).data.replace('NOTE C, 24\nEND','again: NOTE C, 24\nJUMP again'));
  const {track,profile,programs}=compileProject(fs,path);
  const next=streamApu(null,track,profile,programs);
  let count=0;
  for(let i=0;i<11000;i++){
    const tick=next();
    assert.equal(tick.call,i);
    assert(!tick.done);
    if(tick.sample>120*44100)count+=tick.events.length;
  }
  assert(count>10);
});

test('GBS stream follows variable timer, including zero sample waits',()=>{
  const ticks=[[],[{type:'wait',samples:0},{register:2,value:5}],[{type:'wait',samples:700}],[{type:'wait',samples:800}]];
  const next=streamGbs(()=>ticks.shift());
  assert.equal(next().sample,0);
  assert.deepEqual(next(),{call:1,sample:0,words:[517]});
  assert.equal(next().sample,700);
  assert.equal(next().sample,1500);
});
