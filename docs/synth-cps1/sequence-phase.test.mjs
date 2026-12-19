// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {postFmSequence} from './timed-audio.js';

test('SF2CE FM2 phase reset changes held FM1 only after the attack',async t=>{
  let Processor;
  Object.assign(globalThis,{sampleRate:48000,currentFrame:0,
    AudioWorkletProcessor:class {constructor(){this.port={};}},
    registerProcessor(name,ctor){if(name==='cps1-fm')Processor=ctor;},
  });
  t.after(()=>{for(const key of ['sampleRate','currentFrame','AudioWorkletProcessor','registerProcessor'])delete globalThis[key];});
  await import('./fm-worklet.js');
  const wasmBinary=readFileSync(new URL('../generated/ym2151_wasm.wasm',import.meta.url));
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--phase-lfo']));
  assert.equal(trials.length,8);
  async function render(writes,attack){
    currentFrame=0;
    const processor=new Processor({processorOptions:{wasmBinary}});
    try{
      const ready=await new Promise(resolve=>{processor.port.postMessage=resolve;});
      assert.equal(ready.ready,true);
      const port={postMessage:data=>processor.receive(data,processor.port)};
      const frames=Math.round(sampleRate*0.016);
      // Start the reset on the last device frame of a render quantum.
      const pad=127-(attack*frames)%128;
      const pcm=new Float32Array(pad+(attack+12)*frames);
      const releases=[];
      const write=processor.writeRegister.bind(processor);
      processor.writeRegister=(r,v)=>{
        if(r===1)releases.push([currentFrame,v]);
        write(r,v);
      };
      for(const tick of new Set(writes.map(([t])=>t))){
        // Keep FM2 key commands but disable its stereo outputs.
        const batch=writes.filter(([t])=>t===tick).map(([,r,v])=>
          ({register:r,value:r===33?v&63:v}));
        postFmSequence(port,batch,pad+tick*frames);
      }
      while(currentFrame<pcm.length){
        const left=pcm.subarray(currentFrame,currentFrame+128);
        processor.process([],[[left,new Float32Array(left.length)]]);
        if(currentFrame+left.length===pad+attack*frames+1 && releases.length)
          assert.equal(processor.lfoFrames,Math.round(sampleRate*144/3579545)-1);
        currentFrame+=left.length;
      }
      if(writes.some(([,r])=>r===1)){
        const boundary=pad+attack*frames+1;
        assert.deepEqual(releases,[[boundary-128,2],[boundary,0]]);
      }
      return pcm.subarray(pad);
    }finally{processor.dispose();}
  }
  for(const trial of trials.filter(x=>x.reset)){
    const {mode,delay,expected}=trial;
    const control=trials.find(x=>!x.reset && x.mode===mode && x.delay===delay);
    const attack=delay===3?12:24;
    assert.deepEqual(expected.filter(([,r])=>r!==1),control.expected);
    const i=expected.findIndex(([,r])=>r===1);
    assert.deepEqual(expected.slice(i-1,i+2),[[attack,8,121],[attack,1,2],[attack,1,0]]);
    // With FM1 sensitivity disabled, a reset must have no audible effect.
    const dry=writes=>writes.map(([t,r,v])=>[t,r,r===56?0:v]);
    sampleRate=48000;
    assert.deepEqual(await render(dry(control.expected),attack),await render(dry(expected),attack));
    for(const rate of [44100,48000,96000]){
      sampleRate=rate;
      const plain=await render(control.expected,attack);
      const reset=await render(expected,attack);
      const at=attack*Math.round(sampleRate*0.016);
      const first=reset.findIndex((v,i)=>v!==plain[i]);
      assert.ok(first>=at && first<at+sampleRate*0.016,JSON.stringify({mode,delay,first,at,rate}));
    }
  }
});
