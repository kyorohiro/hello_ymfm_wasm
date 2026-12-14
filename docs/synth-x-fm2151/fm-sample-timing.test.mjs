// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createTimedOpmClient} from '../js/ym2151_timed.js';
import {createTimedSampleClient} from '../js/okim6258_timed.js';

test('bass and kick start and repeat at identical audio frames across different commit quanta',async()=>{
  const rate=48000;
  let ready;
  Object.assign(globalThis,{sampleRate:rate,currentFrame:0,
    AudioWorkletProcessor:class {constructor(){this.port={postMessage:ready};}},registerProcessor(){}});
  async function open(Processor,chip,client,clock){
    const wasmBinary=await readFile(new URL('../generated/'+chip+'_wasm.wasm',import.meta.url));
    const started=new Promise(resolve=>{ready=resolve;});
    const processor=new Processor({processorOptions:{wasmBinary,clock}});
    assert.equal((await started).ready,true);
    const port={postMessage(message){processor.receive(message,{postMessage:data=>port.onmessage({data})});},close(){}};
    return {processor,api:client(port,{clock})};
  }
  try{
    const {TimedOpmProcessor}=await import('../js/ym2151_timed_worklet.js');
    const {TimedSampleProcessor}=await import('../js/okim6258_timed_worklet.js');
    const fm=await open(TimedOpmProcessor,'ym2151',createTimedOpmClient,4000000);
    const pcm=await open(TimedSampleProcessor,'okim6258',createTimedSampleClient,8000000);
    await pcm.api.loadMemory(new Uint8Array(2048).fill(0x17));
    const events=[[],[]],chips=[fm,pcm];
    const programs=[fm.api.build(r=>r.atSample(37).noteOn(0,'C3').atSample(311).keyOff(0),{referenceSampleRate:rate}),
      pcm.api.build(r=>r.atSample(37).play().atSample(311).stop(),{referenceSampleRate:rate})];
    for(const [i,{api,processor}] of chips.entries()){
      const apply=processor.apply.bind(processor);
      processor.apply=(command,port,frame,meta)=>{
        if(command.method==='applyTimedOperation' || (meta?.patternName && ['play','stop'].includes(command.method))) events[i].push(frame);
        return apply(command,port,frame,meta);
      };
      await api._timedOperations.stage('run','entry','schedule',[programs[i],{name:'beat',repeatSeconds:.02}]);
    }
    let audible=false;
    function render(){
      for(const {processor} of chips){
        const left=new Float32Array(128);
        processor.process([],[[left,new Float32Array(128)]]);
        if(processor===pcm.processor && left.some(x=>Math.abs(x)>.001)) audible=true;
      }
      globalThis.currentFrame+=128;
    }
    const start=512;
    await fm.api._timedOperations.commit('run','entry',start);
    render();
    await pcm.api._timedOperations.commit('run','entry',start);
    while(currentFrame<start+1300) render();
    assert.deepEqual(events[0],[start+37,start+311,start+997,start+1271]);
    assert.deepEqual(events[1],events[0]);
    assert.ok(audible);
    for(const {api} of chips) await api._timedOperations.releaseOwner('entry');
    while(currentFrame<start+3400) render();
    assert.equal(events[1].length,4);
    assert.equal(events[0].length,4);
    assert.equal((await pcm.api.captureState()).playing,false);
    for(const {api} of chips) api.dispose();
  }finally{
    for(const key of ['sampleRate','currentFrame','AudioWorkletProcessor','registerProcessor']) delete globalThis[key];
  }
});
