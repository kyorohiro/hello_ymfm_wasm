// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compileNativeScore} from '../pcm-native-score.mjs';

const [fixture,wasmDir]=process.argv.slice(2);
if (!wasmDir) throw Error('Pass the Native fixture path and the MP2K WASM build directory');
const note=(tick,duration,note)=>({tick,duration,note,velocity:127,priority:8});
const track=(channel,notes)=>({channel,program:channel,notes});
const base={version:1,ppq:24,bpm:150};
const song={...base,patterns:{
  riff:{endTick:8,tracks:[track(0,[note(0,4,48)]),track(1,[note(6,4,72)])]},
  coda:{endTick:8,tracks:[track(0,[note(0,5,55)]),track(1,[note(3,3,67)])]}
},order:[{call:'riff',repeat:3},{call:'coda'}]};
const flat={...base,endTick:32,tracks:[
  track(0,[note(0,4,48),note(8,4,48),note(16,4,48),note(24,5,55)]),
  track(1,[note(6,4,72),note(14,4,72),note(22,4,72),note(27,3,67)])
]};
const score=compileNativeScore(song,224),written=compileNativeScore(flat,224);
assert.deepEqual(score,written);
const ticks=[0,0,4,6,6,8,10,12,14,16,18,20,22,24,26,27,29,30];
const native=execFileSync(fixture,['compiled-score'],{input:score.bytes});
assert.deepEqual(native,execFileSync(fixture,['compiled-score'],{input:written.bytes}));
const {default:load}=await import(pathToFileURL(resolve(wasmDir,'mp2k_pcm_wasm.js')));
const w=await load({wasmBinary:await readFile(resolve(wasmDir,'mp2k_pcm_wasm.wasm'))});
const p=w._mp2k_tracks_create(0,224,48000,4),src=w._malloc(257),events=w._malloc(score.bytes.length),out=w._malloc(576);
let seq=0,pos=0;
try {
  for (let i=0;i<256;i++) w.HEAPU8[src+i]=i-128;
  w.HEAPU8[src+256]=0;
  assert.equal(w._mp2k_tracks_pcm_program(p,0,src,256,0,255,255,255,128),1);
  assert.equal(w._mp2k_tracks_psg_program(p,1,2,2,0,0,8,0),1);
  w.HEAPU8.set(score.bytes,events);
  seq=w._mp2k_sequence_create(p,0,score.initialTempo,events,score.bytes.length/12);
  assert.ok(seq);
  const triggers=[];
  for (let frame=0;frame<40;frame++) {
    const count=w._mp2k_sequence_step(seq),n=w._mp2k_tracks_tick_all(p,out);
    assert.equal(count,ticks.filter(t=>t===frame).length,'dispatch at '+frame);
    assert.equal(w._mp2k_tracks_pcm_render(p,224,out+128,out+352),1);
    const regs=w.HEAPU8.subarray(out,out+2*n);
    for (let i=0;i<regs.length;i+=2) if (regs[i]===0x6d && regs[i+1]&128) triggers.push(frame);
    const data=Buffer.from([count,w._mp2k_tracks_psg_route(p),n,...regs,...w.HEAPU8.subarray(out+128,out+576)]);
    assert.deepEqual(data,native.subarray(pos,pos+data.length),'registers and FIFO at '+frame);
    pos+=data.length;
  }
  assert.equal(pos,native.length);
  // Release may also write the trigger bit. No phase reset at a phrase boundary.
  for (const f of [6,14,22,27]) assert.ok(triggers.includes(f));
  for (const f of [8,16,24]) assert.ok(!triggers.includes(f));
} finally {
  w._mp2k_sequence_destroy(seq); w._free(out); w._free(events); w._free(src); w._mp2k_tracks_destroy(p);
}
console.log('Repeat ×3 and coda matched the written score: 40 updates, Square 2 writes and 17920 FIFO bytes.');
