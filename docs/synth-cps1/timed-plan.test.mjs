// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {planTools} from './timed-plan.js';
import {createRegisterTimedProcessor} from '../js/register_timed_processor.js';
import {attachRegisterTimedClient} from '../js/register_timed_client.js';

for(const chip of ['ym2151','msm6295']){
  test(chip+' schedules ordered bytes at sample offsets and cancels repeats',async()=>{
    let frame=0,position=0;
    const events=[],tools=planTools(chip);
    const queue=createRegisterTimedProcessor({
      nowFrame:()=>frame,sampleRate:48000,write:(r,v)=>events.push([position,r,v]),
      checkAvailable(){},defaultOwner:'test',reportError:assert.fail,
    },tools);
    const api=attachRegisterTimedClient({},request=>queue.request(request),tools);
    const fm=chip==='ym2151';
    const plan=api.build(b=>{
      if(fm){b.keyOn(2,15);b.atSample(6).keyOff(2);}
      else{b.play(2,5,3);b.atSample(6).stop(2);}
    });
    const compiled=await api.compile(plan);
    assert.deepEqual(compiled.map(w=>w.value),fm?[122,2]:[133,67,32]);
    assert.throws(()=>tools.validateOperations({...plan,chip:'other'}));
    await api.schedule(plan,{name:'a',repeatSeconds:0.01});
    function render(frames){
      queue.render(frames,(offset,count)=>{position=frame+offset+count;});
      frame+=frames;
    }
    render(640);
    const first=fm?[[128,8,122],[134,8,2]]:[[128,0,133],[128,0,67],[134,0,32]];
    assert.deepEqual(events,[...first,...first.map(([n,r,v])=>[n+480,r,v])]);
    await api.clearSchedule('a');render(960);
    assert.equal(events.length,first.length*2);
  });
}

test('CPS1 FM Worklet renders both saved operator masks at the compiled frames',async t=>{
  let Processor,ready;
  const started=new Promise(resolve=>{ready=resolve;});
  Object.assign(globalThis,{sampleRate:48000,currentFrame:0,
    AudioWorkletProcessor:class {constructor(){this.port={postMessage:ready};}},
    registerProcessor(name,ctor){if(name==='cps1-fm')Processor=ctor;},
  });
  t.after(()=>{for(const key of ['sampleRate','currentFrame','AudioWorkletProcessor','registerProcessor'])delete globalThis[key];});
  await import('./fm-worklet.js');
  const {readFile}=await import('node:fs/promises');
  const wasmBinary=await readFile(new URL('../generated/ym2151_wasm.wasm',import.meta.url));
  const processor=new Processor({processorOptions:{wasmBinary}});
  assert.equal((await started).ready,true);
  t.after(()=>processor.dispose());
  const api=attachRegisterTimedClient({},payload=>new Promise((resolve,reject)=>{
    processor.receive({timedRequest:{seq:1},payload},{postMessage:reply=>reply.failure?reject(Error(reply.failure)):resolve(reply.value)});
  }),planTools('ym2151',ch=>[5,10][ch]));
  const plan=api.build(b=>b.atSample(37).noteOn(0,'C3').noteOn(1,'G4')
    .atSample(213).keyOff(1).atSample(451).keyOff(0));
  const trace=await api.compile(plan);
  const receipt=await api.schedule(plan,{name:'duet',repeatSeconds:.02});
  const writes=[];
  let cursor=0;
  const render=processor.renderFrames.bind(processor),write=processor.scheduledWrite.bind(processor);
  processor.renderFrames=(l,r,offset,n)=>{render(l,r,offset,n);cursor=currentFrame+offset+n;};
  processor.scheduledWrite=(reg,value)=>{writes.push([cursor-receipt.startFrame,reg,value]);write(reg,value);};
  function advance(end){
    while(currentFrame<end){
      processor.process([],[[new Float32Array(128),new Float32Array(128)]]);
      globalThis.currentFrame+=128;
    }
  }
  advance(receipt.startFrame+1500);
  const expected=trace.map(w=>[Math.round(w.offsetSeconds*48000),w.register,w.value]);
  assert.deepEqual(expected.filter(w=>w[1]===8),[[37,8,40],[37,8,81],[213,8,1],[451,8,0]]);
  assert.deepEqual(writes,[...expected,...expected.map(([n,r,v])=>[960+n,r,v])]);
  processor.receive({clearTimeline:true});
  const count=writes.length;
  advance(currentFrame+2048);
  assert.equal(writes.length,count);
});
