// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createTimedOpmClient,buildOpmOperations} from '../js/ym2151_timed.js';

test('X OPM stages two saved operator masks and releases each channel at its compiled frame',async()=>{
  let Processor,ready;
  const started=new Promise(resolve=>{ready=resolve;});
  Object.assign(globalThis,{sampleRate:48000,currentFrame:0,
    AudioWorkletProcessor:class {constructor(){this.port={postMessage:ready};}},
    registerProcessor(_name,type){Processor=type;},
  });
  try{
    await import('../js/ym2151_timed_worklet.js');
    const wasmBinary=await readFile(new URL('../generated/ym2151_wasm.wasm',import.meta.url));
    const processor=new Processor({processorOptions:{wasmBinary}});
    assert.equal((await started).ready,true);
    const port={postMessage(message){processor.receive(message,{postMessage:data=>port.onmessage({data})});},close(){}};
    const chip=createTimedOpmClient(port,{clock:4000000});
    await chip.setClock(4000000);
    const pattern=buildOpmOperations(r=>r.atSample(37).noteOn(0,'C4').atSample(218).noteOn(1,'G4')
      .atSample(473).keyOff(0).atSample(691).keyOff(1),{referenceSampleRate:48000},[8,12]);
    const compiled=await chip.compile(pattern);
    const timing=chip._timedOperations;
    await timing.stage('run','entry','schedule',[pattern,{name:'duet',repeatSeconds:.1}]);
    const {reservations:[{startFrame}]}=await timing.commit('run','entry');
    let frame;
    const writes=[],apply=processor.apply.bind(processor);
    processor.apply=(command,port,f,meta)=>{
      if(command.method==='applyTimedOperation') frame=f;
      if(command.method==='writeRegister' && meta?.timedOperation) writes.push([frame-startFrame,...command.args]);
      return apply(command,port,f,meta);
    };
    const render=()=>{processor.process([],[[new Float32Array(128),new Float32Array(128)]]);globalThis.currentFrame+=128;};
    while(currentFrame<=startFrame+691) render();
    assert.deepEqual(writes,compiled.map(w=>[Math.round(w.offsetSeconds*48000),w.register,w.value]));
    assert.deepEqual(writes.filter(([,r])=>r===8),[[37,8,64],[218,8,97],[473,8,0],[691,8,1]]);
    await timing.releaseOwner('entry');
    while(currentFrame<startFrame+5600) render();
    assert.equal(writes.length,compiled.length);
    chip.dispose();
  }finally{
    for(const key of ['sampleRate','currentFrame','AudioWorkletProcessor','registerProcessor']) delete globalThis[key];
  }
});
