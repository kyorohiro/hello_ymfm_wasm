// SPDX-License-Identifier: BSD-3-Clause
// Run the production worklet twice on the same native sample clock.
import assert from 'node:assert/strict';
import {reedSource} from './instrument.mjs';
import {waveShapes} from './pcm-wave.mjs';

let Processor;
globalThis.AudioWorkletProcessor=class {port={postMessage(){}}};
globalThis.registerProcessor=(_,ctor)=>{Processor=ctor;};
globalThis.sampleRate=48000;
await import('./worklet.mjs');
const reference=new Processor(), monitored=new Processor();
const send=(p,data)=>p.port.onmessage({data});
const pcm={...reedSource,wav:'reed.wav',rootKey:60,loop:true,loopStart:0};
const voices=[...Array(12).fill(pcm),{type:'square1',duty:1},{type:'square2',duty:2},
  {type:'wave',points:waveShapes.triangle},{type:'noise',width:7}];
for (const p of [reference,monitored]) {
  send(p,{type:'voices',count:12});
  send(p,{type:'rate',length:704});
  send(p,{type:'inspectTrack',track:0});
  send(p,{type:'inspectWav',wav:pcm.wav});
  send(p,{type:'pitchLfo',track:0,speed:13,depth:16});
  voices.forEach((sample,track)=>{
    send(p,{type:'trackSample',sample,track});
    send(p,{on:true,id:track+1,track,key:48+track,velocity:96,priority:8});
  });
}
const outputs=()=>[new Float32Array(128),new Float32Array(128)];
const baseline=outputs(), observed=outputs();
const allowed={closed:[],direct:['fifoWave'],lfo:['lfoState'],pcm:['playhead','slotState']};
let panel='closed',seen=new Set(),pairs=0;
const monitorTypes=new Set(Object.values(allowed).flat());
monitored.port.postMessage=({type})=>{
  if (!monitorTypes.has(type)) return;
  assert.ok(allowed[panel].includes(type),panel+' unexpectedly sent '+type);
  seen.add(type);
};
reference.port.postMessage=({type})=>assert.ok(!monitorTypes.has(type));
for (globalThis.currentFrame=0;currentFrame<180*sampleRate;globalThis.currentFrame+=128) {
  // Five seconds per panel, nine complete rounds.
  const next=Object.keys(allowed)[Math.floor(currentFrame/(5*sampleRate))%4];
  if (next!==panel) {
    assert.deepEqual(seen,new Set(allowed[panel]));
    panel=next;seen=new Set();
    send(monitored,{type:'monitorFifos',enabled:panel==='direct'});
    send(monitored,{type:'monitorPlayhead',enabled:panel==='pcm'});
    send(monitored,{type:'inspectSlot',slot:panel==='pcm'?0:null});
    send(monitored,{type:'monitorLfo',enabled:panel==='lfo'});
    assert.equal(Boolean(monitored.fifoBuffer),panel==='direct');
  }
  const count=Math.floor((reference.phase+128*16777216)/(sampleRate*reference.chip.mode.divider));
  reference.process([],[baseline]);
  monitored.process([],[observed]);
  for (const fifo of ['a','b']) assert.deepEqual(monitored[fifo].subarray(0,count),reference[fifo].subarray(0,count));
  assert.deepEqual(observed,baseline);
  pairs+=count;
}
assert.deepEqual(seen,new Set(allowed[panel]));
assert.equal(monitored.chip.slots.filter(Boolean).length,12);
assert.equal(monitored.chip.psgVoices.filter(Boolean).length,4);
assert.ok(baseline.some(channel=>channel.some(value=>value!==0)));
console.log('180 s, 12 PCM + 4 PSG, 704 samples/update:',pairs,'identical native FIFO pairs and',currentFrame,'identical stereo output frames.');
