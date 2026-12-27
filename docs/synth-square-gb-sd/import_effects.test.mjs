// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {delimiter} from 'node:path';
import {sequenceProfile} from './analyzer/gbs_sequence.js';
import {importTracks} from './project/import.js';
import {projectZip,importProject} from './project/archive.js';
import {layouts} from './project/effect_layouts.js';
import {compileEffect} from './project/effects.js';
import {streamWithSfx} from './sfx_stream.js';
import {prepare,request} from './sfx_probe.mjs';
import {decodeEffectStream} from './sfx.js';

test('Relocate effect loops per channel and distinguish stop from omission',()=>{
  for(const profile of Object.keys(layouts)){
    const input=compileEffect('CH4 LOOP 256\nCH4 2 00 00\nCH4 ENDLOOP',profile);
    const [r]=decodeEffectStream(input.noise,profile,4);
    assert.equal(r.repeat.count,256);
    assert.equal(r.source.line,2);
    assert.equal(input.pulse===null,profile==='ffl3');
    assert.equal(compileEffect('CH1 END',profile).pulse.bytes.length,1);
    for(const text of ['CH4 LOOP 2','CH4 LOOP 2\nCH4 ENDLOOP','CH1 LOOP 16','CH1 INCOMPLETE','CH1 END\nCH1 END'])
      assert.throws(()=>compileEffect(text,profile));
  }
});

for(const path of (process.env.SQUARE_SFX_GBS??'').split(delimiter).filter(Boolean)){
  const bytes=await readFile(path),digest=createHash('sha256').update(bytes).digest('hex');
  const profile=sequenceProfile(digest);
  test(profile+' imported SFX after Project ZIP round trip vs GBS CPU',async()=>{
    const fs=await importProject(projectZip(importTracks(bytes,profile,digest)));
    const entries=fs.list().filter(f=>f.path.endsWith('.sfx'));
    assert.equal(entries.length,{ffa:37,ffl1:36,ffl2:57,ffl3:65}[profile]);
    let plays=0,writes=0;
    const mismatches=[];
    for(let id=1;id<=entries.length;id++){
      const file='/sfx/'+String(id).padStart(3,'0')+'.sfx';
      const compile=()=>compileEffect(fs.get(file).data,profile,file);
      if(profile==='ffl2'&&id===57){assert.throws(compile,/GBS ends/);continue;}
      const cpu=prepare(bytes,1,profile==='ffl2'),seq=streamWithSfx(bytes,1,profile);
      for(let i=0;i<16;i++)seq();
      seq.start(compile());
      const forever=profile==='ffa'&&[23,27].includes(id);
      let tail=0;
      for(let i=0;i<2048;i++){
        const batch=i?cpu():request(cpu,layouts[profile][0],id);
        const expected=batch.filter(w=>w.register!==undefined).map(w=>w.register<<8|w.value);
        const {words,sfx}=seq();
        if(words.length!==expected.length||words.some((w,j)=>w!==expected[j])){
          mismatches.push([id,i]);break;
        }
        plays++;writes+=words.length;
        if(![1,4].some(ch=>sfx[ch]&&sfx[ch].end==null)&&++tail===4)break;
      }
      if(!mismatches.length)assert.equal(tail,forever?0:4,'ID '+id);
    }
    console.log({profile,plays,writes,mismatches});
    assert.deepEqual(mismatches,[]);
  });
}
