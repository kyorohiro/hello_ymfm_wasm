// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {compileProject,newProject} from './project/files.js';
import {streamApu} from './driver/apu.js';
import {streamWithSfx} from './sfx_stream.mjs';

const pulse={base:0x5000,bytes:Uint8Array.of(3,0,64,136,23,128,0)};
const noise={base:0x5100,bytes:Uint8Array.of(1,120,47,0)};
for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  test(profile+' Project without GBS runs the score through staggered SFX endings',()=>{
    const {track,programs}=compileProject(newProject(profile),'/sequences/main.seq');
    const score=streamApu(null,track,profile,programs);
    const play=streamWithSfx(null,track,profile,programs);
    assert.throws(()=>play.start({pulse}),/INIT/);
    for(let i=0;i<16;i++)assert.deepEqual(play(),score());
    assert.throws(()=>play.start({}),/stream/);
    play.start({pulse,noise});
    assert.throws(()=>play.start({noise}),/pending/);
    for(let i=0;i<36;i++){
      const batch=play(),baseline=score();
      assert.deepEqual(batch.events,baseline.events);
      assert.equal(batch.sample,baseline.sample);
      if(i===0){
        assert(batch.words.includes(0x0317));
        assert(batch.words.includes(0x122f));
      }
      if(i===1&&profile!=='ffl1')assert(batch.words.includes(0x1380));
      if(i===3)assert(batch.words.includes(0));
    }
    play.start({pulse});
    assert(play().words.includes(0x0317));
  });
}

for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  test(profile+' replacement preserves the original clock only for a skipped III channel',()=>{
    const {track,programs}=compileProject(newProject(profile),'/sequences/main.seq');
    const play=streamWithSfx(null,track,profile,programs);
    for(let i=0;i<16;i++)play();
    const two={...pulse,bytes:Uint8Array.of(3,0,64,136,23,128,1,0,64,136,99,128,0)};
    play.start({pulse:two,noise});
    play();
    assert.throws(()=>play.start({pulse,noise:{base:0,bytes:Uint8Array.of(1)}}),/Truncated/);
    play.start({noise});
    const next=play().words;
    assert(next.includes(0x122f));
    assert.equal(next.includes(0),profile!=='ffl3');
    play();
    assert.equal(play().words.includes(0x0363),profile==='ffl3');
  });
}
