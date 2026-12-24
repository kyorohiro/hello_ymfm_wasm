// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createStoredZipBytes} from "../vgm_analyzer/stored_zip.js";
import {hesSources,captureSeconds,startSong,captureSong} from './hes_import.js';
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

test('HES playlists resolve relative paths independently inside a ZIP',async()=>{
  const data=new Uint8Array(await probe().arrayBuffer());
  const zip=createStoredZipBytes([
    {name:'a/probe.hes',data},{name:'b/probe.hes',data},
    {name:'b/list.m3u',data:new TextEncoder().encode('PROBE.HES::HES,$04,Probe\\, test,0:03,,0:02,1')}
  ]);
  const [first,second]=await hesSources([new File([zip],'test.ZIP')]);
  assert.deepEqual(first.entries,[]);
  assert.deepEqual(second.entries,[{id:4,title:'Probe, test',seconds:3,fadeSeconds:2}]);
  assert.equal(captureSeconds(second.entries[0]),3);
  assert.equal(await startSong(second.file),255);
});

test('loose HES uses optional playlist timing with a manual fallback',async()=>{
  const list=new File(['probe.hes::HES,0,Long,6:01\nprobe.hes::HES,1,Unknown'],'list.m3u');
  const [source]=await hesSources([list,probe()]);
  assert.deepEqual(source.entries.map(captureSeconds),[300,60]);
  assert.equal(captureSeconds({seconds:1.1}),2);
  assert.equal((await hesSources([probe()]))[0].hasPlaylist,false);
  await assert.rejects(hesSources([list]),/Select the HES/);
  await assert.rejects(hesSources([probe(),probe()]),/Ambiguous/);
  const zip={name:'big.zip',size:16*1024*1024+1};
  await assert.rejects(hesSources([zip]),/16 MiB/);
  await assert.rejects(hesSources([zip,list]),/one ZIP/);
});
