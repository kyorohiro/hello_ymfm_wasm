// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {startSong,captureSong} from './hes_import.js';
import {captureHes} from '../vgm_analyzer/hes/capture.js';
import {prepareHuc6280SongSource} from './song_source.js';

function probe(program=[0x8d,0,8,0xa9,7,0x8d,2,0x14,0x60]){
  const bytes=new Uint8Array(32+program.length);
  bytes.set([72,69,83,77,0,255,0,0x40,255,248,1]);
  bytes.set([68,65,84,65,program.length,0,0,0,0,32],16);
  bytes.set(program,32);
  return Object.assign(new Blob([bytes]),{name:'probe.HES'});
}
const trace=(bytes,track,seconds)=>captureHes(bytes,{track,seconds});
test('HES header ID and selected ID are independent and capture is frame bounded',async()=>{
  const file=probe();
  assert.equal(await startSong(file),255);
  const {buffer,name}=await captureSong(file,0,2,new AbortController().signal,trace);
  assert.equal(name,'probe-hes-0-2s.vgm');
  assert.deepEqual([...new Uint8Array(buffer,256,3)],[0xb9,0,0]);
  assert.equal((await prepareHuc6280SongSource(buffer)).totalSamples,88200);
});
test('Invalid input and entries with no PSG writes do not yield a song',async()=>{
  const signal=new AbortController().signal;
  await assert.rejects(startSong(new Blob(['HESM'])),/header/);
  await assert.rejects(startSong({size:4194305}),/4 MiB/);
  for(const id of [-1,256,1.2,NaN])await assert.rejects(captureSong(probe(),id,1,signal,trace),/song ID/);
  for(const n of [0,301,1.2,NaN])await assert.rejects(captureSong(probe(),1,n,signal,trace),/seconds/);
  await assert.rejects(captureSong(probe([0xa9,7,0x8d,2,0x14,0x60]),0,1,signal,trace),/No PSG/);
});
test('Aborting a capture terminates the worker and rejects without waiting for its timeout',async t=>{
  const prior=globalThis.Worker;
  t.after(()=>{if(prior===undefined)delete globalThis.Worker;else globalThis.Worker=prior;});
  let stopped=0;
  const controller=new AbortController();
  globalThis.Worker=class {
    postMessage(){controller.abort();}
    terminate(){stopped++;}
  };
  await assert.rejects(captureSong(probe(),4,1,controller.signal),{name:'AbortError'});
  assert.equal(stopped,1);
});
