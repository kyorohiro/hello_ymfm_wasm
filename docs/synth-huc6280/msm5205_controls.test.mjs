// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createMSM5205PCM} from '../js/msm5205_pcm.js';
import {msmPlaybackView} from './msm5205_controls.js';

test('the next nibble is absolute, wraps to an odd offset and disappears on natural end',async()=>{
  const wasmBinary=await readFile(new URL('../generated/msm5205_wasm.wasm',import.meta.url));
  const core=await createMSM5205PCM({sampleRate:32000,wasmBinary});
  try{
    core.prepare(Uint8Array.of(1,2,3,4));
    for(const loop of [true,false]){
      core.play({offset:3,length:3,rate:15,loop});
      const monitor=()=>msmPlaybackView(core.readState(),0,8);
      for(const [next,byte,half] of [[3,1,'L'],[4,2,'H'],[5,2,'L']]){
        const view=monitor();
        assert.deepEqual([view.next,view.byte,view.half],[next,byte,half]);
        assert.equal(view.span.wrap,loop);
        assert.equal(view.head,next*12.5+'%');
        core.render(new Float32Array(1),new Float32Array(1));
      }
      if(loop)assert.equal(monitor().next,3);
      else assert.equal(monitor(),null);
      core.stop();assert.equal(monitor(),null);
    }
  }finally{core.dispose();}
});

test('zoom clips the span, return marker and cursor separately, without moving the RAM address',()=>{
  const state={mode:'pce',state:'playing',offset:3,length:6,loop:true,positionNibbles:7};
  const left=msmPlaybackView(state,1,5);
  assert.deepEqual(left.span,{left:'50%',width:'50%',wrap:true});
  assert.equal(left.head,null);
  const right=msmPlaybackView(state,7,11);
  assert.deepEqual(right.span,{left:'0%',width:'50%',wrap:false});
  assert.equal(right.head,'0%');
  assert.equal(right.byte,3);
  assert.equal(msmPlaybackView(state,10,12).span,null);
  assert.equal(msmPlaybackView({...state,mode:'raw'},0,131072),null);
  const last=msmPlaybackView({...state,offset:131071,length:1,positionNibbles:131071},0,131072);
  assert.equal(last.byte,0xffff);assert.equal(last.half,'L');
});
