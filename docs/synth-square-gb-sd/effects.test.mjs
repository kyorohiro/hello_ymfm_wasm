// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {compileEffect,exampleEffect} from './project/effects.js';
import {newProject,compileProject,runProject} from './project/files.js';
import {projectZip,importProject} from './project/archive.js';
import {streamWithSfx} from './sfx_stream.js';

for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  test(profile+' without triggers matches pre-rendered APU writes for five seconds',()=>{
    const fs=newProject(profile),path='/sequences/main.seq';
    const {track,programs}=compileProject(fs,path);
    const {trace}=runProject(fs,path,5);
    const next=streamWithSfx(null,track,profile,programs);
    for(let i=0;i<trace.frames.length-1;i++){
      const tick=next();
      assert.equal(tick.sample,trace.frames[i]);
      assert.deepEqual(tick.words,[...trace.words.subarray(trace.offsets[i],trace.offsets[i+1])]);
    }
  });
  test(profile+' Project SFX round trip, independent clocks and recovery',async()=>{
    const fs=newProject(profile);
    fs.writeText('/sfx/hit.sfx',exampleEffect);
    const restored=await importProject(projectZip(fs));
    const {track,programs}=compileProject(restored,'/sequences/main.seq');
    const next=streamWithSfx(null,track,profile,programs);
    next();
    next.start(compileEffect(restored.get('/sfx/hit.sfx').data,profile));
    const calls=Array.from({length:13},()=>next().words);
    assert(calls[0].includes(0x0340)&&calls[0].includes(0x1232));
    assert(calls[5].includes(0x03c0));
    assert(calls[12].includes(0));
    const only=compileEffect('; comment\r\nCH4 1 61 3a ; hit',profile);
    assert.deepEqual([...only.noise.bytes],[1,97,58,0]);
    assert.deepEqual(only.pulse?.bytes??null,profile==='ffl3'?null:Uint8Array.of(0));
  });
}
test('reject control bytes in durations, invalid rows and empty input',()=>{
  for(const row of ['CH4 224 00 00','CH1 3 10','CH2 4 10 20','CH4 0 00 00','CH4 1 100 00','CH4 1 1G 01'])
    assert.throws(()=>compileEffect('; comment\n'+row,'ffl1'),/Line 2/);
  assert.throws(()=>compileEffect('CH4 239 00 00','ffa'),/238/);
  assert.throws(()=>compileEffect('','ffl3'),/Add/);
  assert.equal(compileEffect('CH4 238 00 00','ffa').noise.bytes[0],238);
});
