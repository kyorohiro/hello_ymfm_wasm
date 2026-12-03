// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import { speechPlanTools } from './timed-plan.js';
import { editableFrame, pack, presets } from './frames.js';
import { attachRegisterTimedClient } from '../js/register_timed_client.js';

test('timed speech uses the audio clock and changes a held frame at its boundary',async()=>{
  let Processor;
  globalThis.sampleRate=8000;
  globalThis.currentFrame=0;
  globalThis.AudioWorkletProcessor=class {port={postMessage(){}};};
  globalThis.registerProcessor=(_,ctor)=>{Processor=ctor;};
  await import('./worklet.js');
  const proc=new Processor();
  const preset={version:1,pitch:65,frames:[pack({...presets['あ'][0],duration:0,amp:4})]};
  const api=attachRegisterTimedClient({},p=>proc.timeline.request(p),speechPlanTools(()=>preset));
  const plan=api.build(b=>{
    b.keyOn(0);
    b.atSample(10).setFrame(0,0,{amp:10});
    b.atSample(100).keyOff(0);
  },{referenceSampleRate:8000});
  assert.equal(editableFrame(preset.frames[0]).amp,4);
  const compiled=await api.compile(plan);
  assert.deepEqual(compiled.map(e=>e.action),['start','frames','cut']);
  assert.equal(compiled[1].offsetSeconds,10/8000);
  await api.schedule(plan,{name:'voice',repeatSeconds:1});
  function render(count) {
    const samples=new Float32Array(count);
    proc.process([],[[samples]]);
    globalThis.currentFrame+=count;
    return samples;
  }
  assert.ok(render(128).every(v=>v===0));
  render(10);
  const first=proc.voice.target;
  render(1);
  assert.equal(proc.voice.target,first);
  assert.ok(proc.voice.frames[0].amp>first.amp);
  assert.ok(render(54).some(v=>v!==0));
  assert.equal(proc.voice.target,proc.voice.frames[0]);
  render(35);
  assert.deepEqual([...render(2)],[0,0]);
  await api.clearSchedule('voice');
  assert.ok(render(8100).every(v=>v===0));
});
