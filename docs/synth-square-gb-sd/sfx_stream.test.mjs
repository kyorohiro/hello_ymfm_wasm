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
    play.start({pulse,noise});
    for(let i=0;i<36;i++){
      const batch=play(),baseline=score();
      assert.deepEqual(batch.events,baseline.events);
      assert.equal(batch.sample,baseline.sample);
      if(i===0){
        assert(batch.words.includes(0x0317));
        assert(batch.words.includes(0x122f));
        assert.throws(()=>play.start({noise}),/idle/);
      }
      if(i===1&&profile!=='ffl1')assert(batch.words.includes(0x1380));
      if(i===3)assert(batch.words.includes(0));
    }
    play.start({pulse});
    assert(play().words.includes(0x0317));
  });
}
