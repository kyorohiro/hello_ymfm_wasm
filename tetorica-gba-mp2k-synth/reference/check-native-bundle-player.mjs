// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {compileNativeBundle} from '../pcm-native-bundle.mjs';
import {zipSync,unzipSync} from '../../docs/playground/vendor/fflate.js';

const player=resolve(process.argv[2]);
const tmp=await mkdtemp(join(tmpdir(),'mp2k-bundle-'));
try {
  function song(bank,key,pan,duration) {
    return {version:1,ppq:24,bpm:150,endTick:duration,tracks:[{channel:0,program:0,bank,
      changes:[{tick:0,control:'pan',value:pan}],notes:[{tick:0,duration,note:key,velocity:127,priority:8}]}]};
  }
  const bg=song(0,48,24,36),fx=song(7,67,106,10);
  function voice(bank) {
    const length=bank?53:97;
    return {samples:Int8Array.from({length:length+1},(_,i)=>(i*13%length)-length/2),
      rate:13379,rootKey:60,loop:true,loopStart:0,adsr:{attack:255,decay:255,sustain:255,release:0}};
  }
  async function extract(name,files) {
    const folder=join(tmp,name);
    for (const [path,data] of Object.entries(unzipSync(zipSync(files)))) {
      const target=join(folder,path);
      await mkdir(dirname(target),{recursive:true});
      await writeFile(target,data);
    }
    return folder;
  }
  const solo=await extract('solo',compileNativeBundle(bg,voice,224));
  const pair=await extract('pair',compileNativeBundle(bg,voice,224,fx));
  function capture(folder,...updates) {
    const bytes=execFileSync(player,[folder,'--fifo','40',...updates.map(String)]);
    assert.equal(bytes.length,40*448);
    return bytes;
  }
  const bass=capture(solo),once=capture(pair,5),late=capture(pair,9),twice=capture(pair,5,9);
  assert.deepEqual(capture(pair),bass);
  const span=(buf,start,end)=>buf.subarray(start*448,end*448);
  assert.deepEqual(span(twice,0,9),span(once,0,9));
  assert.notDeepEqual(span(twice,5,9),span(bass,5,9));
  assert.deepEqual(span(twice,9,40),span(late,9,40));
  assert.notDeepEqual(span(twice,9,15),span(once,9,15));
  assert.deepEqual(span(twice,21,40),span(bass,21,40));
  assert.ok(span(bass,21,32).some(byte=>byte!==0));
  console.log('Native bundle player: single-song and paired BGM match; retrigger during held effect replaces only slot 1.');
} finally {
  await rm(tmp,{recursive:true,force:true});
}
