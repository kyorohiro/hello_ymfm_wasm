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

for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  test(profile+' monitor retains source rows, independent returns and queued snapshots',()=>{
    const fs=newProject(profile);
    const {track,programs}=compileProject(fs,'/sequences/main.seq');
    const next=streamWithSfx(null,track,profile,programs);
    next();
    next.start(compileEffect('; sound\nCH1 2 00 80 82 40 86\n\nCH4 1 61 32\nCH1 3 00 80 62 C0 86 ; tail',profile,'hit'));
    const [a,b,c,d,e,f]=Array.from({length:6},()=>next().sfx);
    assert.equal(a.trigger,1);
    assert.equal(a[1].source.line,2);
    assert.equal(a[4].source.line,4);
    assert.equal(a[4].end,undefined);
    assert.equal(b[4].end,2);
    assert.equal(b[1],a[1]);
    assert.equal(c[1].start,3);
    assert.deepEqual(c[1].source,{file:'hit',line:5,row:'CH1 3 00 80 62 C0 86'});
    assert.equal(c,d);
    assert.equal(d,e);
    assert.equal(e[1].end,undefined);
    assert.equal(f[1].end,6);
    assert.equal(f[4].end,2);
    assert.equal(next().sfx,f);
  });
  test(profile+' monitor follows replacement without assigning the wrong file to CH1',()=>{
    const fs=newProject(profile);
    const {track,programs}=compileProject(fs,'/sequences/main.seq');
    const next=streamWithSfx(null,track,profile,programs);
    next();
    next.start(compileEffect('CH1 3 00 80 82 40 86\nCH4 5 61 32',profile,'first'));
    const first=next().sfx;
    next.start(compileEffect('CH4 1 71 32',profile,'second'));
    const second=next().sfx;
    assert.equal(first[4].source.file,'first');
    assert.equal(second.trigger,2);
    assert.equal(second[4].source.file,'second');
    assert.equal(second[1].source.file,'first');
    assert.equal(second[1].end,profile==='ffl3'?undefined:2);
    assert.equal(next().sfx[4].end,3);
    assert.equal(next().sfx[1].end,profile==='ffl3'?4:2);
  });
}
