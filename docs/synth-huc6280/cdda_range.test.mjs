// SPDX-License-Identifier: BSD-3-Clause
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCDDAPCM} from '../js/cdda_pcm.js';
import {parseCddaWav} from '../js/cdda_source.js';
import {parseCddaCue} from './cdda_cue.js';
import {createCddaSource} from './cdda_source.js';
import {selectionWav} from './cdda_wave.js';

const wasmBinary=await readFile(new URL('../generated/cdda_wasm.wasm',import.meta.url));
const encode=text=>new TextEncoder().encode(text);
const cue=encode('FILE "stereo A.wav" WAVE\nTRACK 01 AUDIO\nTITLE "First"\nINDEX 01 00:00:00\nTRACK 02 AUDIO\nINDEX 00 00:00:02\nINDEX 01 00:00:03\nFILE b.wav WAVE\nTRACK 07 AUDIO\nINDEX 01 00:00:00');
test('CUE relative paths, 75 sectors/sec, pregap exclusion, new FILE resets time',async()=>{
  const files={'/audio/test.cue':cue};
  for(const file of ['stereo A.wav','b.wav'])files['/audio/'+file]=selectionWav(new DataView(new ArrayBuffer(4*3000)),0,3000);
  const cd=createCddaSource({ensureAudio(){},getAudio(){},readFile:async path=>files[path]});
  await cd.load('/audio/test.cue');
  assert.equal(cd.read().track.frames,1176);
  assert.equal(cd.read().track.title,'First');
  await cd.selectTrack(2);assert.equal(cd.read().track.frames,1236);
  await cd.selectTrack(7);assert.equal(cd.read().track.frames,3000);
  await assert.rejects(cd.play(1,{offset:0,end:1}),/outside/);
  assert.equal(cd.read().selectedTrack,7);
  await cd.dispose();
});
test('reject unsupported CUE modes, bad times, absent or unordered indices',()=>{
  for(const input of ['FILE test.bin BINARY','TRACK 01 MODE1/2352','TRACK 01 AUDIO',
    'TRACK 01 AUDIO\nINDEX 01 00:00:75','TRACK 01 AUDIO\nINDEX 01 00:60:00',
    'TRACK 01 AUDIO\nINDEX 01 00:00:04\nTRACK 02 AUDIO\nINDEX 01 00:00:01'])
    assert.throws(()=>parseCddaCue(encode('FILE a.wav WAVE\n'+input)),/CUE/);
});
const pcm=Uint8Array.from({length:1600},(_,i)=>i*17);
test('selection copies only selected stereo frames, respects buffer offset',()=>{
  const bytes=selectionWav(new DataView(pcm.buffer,8),1,3);
  assert.deepEqual(parseCddaWav(bytes).pcm,pcm.slice(12,20));
  assert.throws(()=>selectionWav(new DataView(pcm.buffer),2,2));
});
for(const sampleRate of [8000,44100,48000,96000]){
  test('loop window matches contiguous PCM through interpolation, pause and seek at '+sampleRate,async()=>{
    const core=await createCDDAPCM({sampleRate,wasmBinary}),reference=await createCDDAPCM({sampleRate,wasmBinary});
    const segment=pcm.slice(16,44);
    core.prepare(pcm);core.play({selection:{start:4,end:11,loop:true}});core.seek(4);
    reference.prepare(Uint8Array.from({length:60000},(_,i)=>segment[i%segment.length]));reference.play();
    const render=(player,n)=>{const l=new Float32Array(n),r=new Float32Array(n);player.render(l,r);return [l,r];};
    assert.deepEqual(render(core,517),render(reference,517));
    core.pause();const frozen=core.status();render(core,128);assert.equal(core.status().positionFrames,frozen.positionFrames);
    core.resume();assert.deepEqual(render(core,512),render(reference,512));
    core.seek(11);assert.equal(core.status().loop,undefined);
    core.play({selection:{start:4,end:11,loop:false}});
    reference.prepare(segment);reference.play();
    assert.deepEqual(render(core,200),render(reference,200));assert.equal(core.status().positionFrames,11);
    core.stop();core.play();assert.equal(core.status().positionFrames,0);
    core.dispose();reference.dispose();
  });
}
