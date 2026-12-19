// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSequenceApi} from './sequencer/code-api.js';

test('1941 loops run on the audio clock across pause, interruption, and stop',async t=>{
  let Processor;
  const messages=[];
  Object.assign(globalThis,{
    currentFrame:0,sampleRate:48000,
    AudioWorkletProcessor:class {constructor(){this.port={postMessage:data=>messages.push(structuredClone(data))};}},
    registerProcessor(name,ctor){if(name==='cps1-oki')Processor=ctor;}
  });
  t.after(()=>{for(const key of ['sampleRate','currentFrame','AudioWorkletProcessor','registerProcessor'])delete globalThis[key];});
  await import('./oki-worklet.js');
  const audio=new Processor();
  const send=data=>audio.port.onmessage({data});
  const writes=[];
  const api=createSequenceApi({
    prepare:rom=>send({rom,epoch:1}),
    write(_,commands,ticket,loops){writes.push(commands);send({commands,ticket,loops});},
    stop:()=>send({epoch:2,commands:[120]})
  });
  const rom=new Uint8Array(0x40000);
  rom.set([0,16,0,0,16,10],8);
  rom.set([0,16,0,0,16,40],16);
  const song=api.sequence.create({OKI1:[['REST',2],['END']]},
    {version:'2.00',okiMode:'driver',sampleBank:rom});
  const render=n=>{
    audio.process([],[[new Float32Array(n),new Float32Array(n)]]);
    globalThis.currentFrame+=n;
  };
  const flush=()=>{
    for(const {voices,ticket,local} of messages.splice(0)){
      if(voices)api.reportOki(ticket,voices.reduce((m,v,i)=>m|(v.playing<<i),0),local);
    }
  };
  await song.step();
  song.effect(1,1,{priority:2,loop:true});
  render(152); // idle poll just taken, trigger due three samples later
  assert.equal(audio.chip.voices[0].playing,false);
  flush();
  assert.equal(writes.length,1);
  send({auditionPaused:true});
  render(128);
  assert.equal(audio.chip.voices[0].playing,false);
  send({auditionPaused:false});
  render(3);
  assert.equal(audio.chip.voices[0].playing,true);
  for(let i=0;i<30;i++)render(128);
  flush();
  assert.equal(writes.length,1);
  assert.ok(song.getTrace().filter(r=>r.mnemonic==='Effect restart').length>10);
  song.effect(1,2,{priority:5});
  render(1024);
  assert.equal(audio.chip.voices[0].playing,false);
  flush();
  assert.equal(writes.length,3);
  assert.equal(audio.chip.voices[0].sample,1);
  song.effect(4,1,{priority:3,loop:true});
  song.stopEffects(1);
  render(2048);
  flush();
  assert.equal(audio.chip.voices[0].playing,false);
  assert.equal(song.getState().oki.effectMask,8);
  song.stop();
  render(2048);
  flush();
  assert.equal(audio.chip.readStatus()&15,0);
});
