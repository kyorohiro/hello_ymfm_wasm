// SPDX-License-Identifier: BSD-3-Clause
import {traceFlow,compilePulseFlow} from "./flow.js";
import test from 'node:test';
import assert from 'node:assert/strict';
import {outputEngine,outputTrace,measure,gateTrace,renderWindows} from './output.mjs';

for(const rate of [32768,44100,48000]){
  test('CH2 park, resumed pulse, DAC cut and end cleanup at '+rate+' Hz',async()=>{
    const engine=await outputEngine(rate);
    try{
      const render=(duty,mode,legend=false)=>measure(engine,outputTrace(legend,duty,mode));
      for(let d=0;d<4;d++){
        const rest=render(d,'rest');
        assert(rest.before.ac>0.15&&rest.after.ac>0.15);
        assert(Math.abs(rest.during.mean-[0.1875,0.125,0,-0.125][d])<0.0001);
        assert(rest.during.ac<0.021);
        assert.deepEqual(render(d,'cut').during,{mean:0,ac:0,peak:0});
        assert(render(d,'hold').during.ac>0.15);
      }
      const rest=render(2,'rest'),end=render(2,'end'),late=render(2,'late',true);
      const expected={32768:0,44100:0.00229827,48000:0.01974076};
      assert(Math.abs(rest.during.ac-expected[rate])<1e-6);
      assert.deepEqual(end.during,rest.during);
      assert.deepEqual(late.during,rest.during);
      assert(end.after.ac<0.021);
      const cleanup=render(2,'end',true);
      for(const w of [cleanup.during,late.tail]){
        assert(w.mean>0.245&&w.mean<0.247&&w.ac<0.001);
      }
    }finally{engine.dispose();}
  });
}

test('CH2 envelope decay and E0 DAC cut precede the same PLAY 97 boundary',async()=>{
  const engine=await outputEngine(44100);
  try{
    for(const level of [[255,240],[255,17],[4,240,255,0],[4,240,255,240]]){
      const trace=gateTrace(level);
      assert.deepEqual(trace[97],[[8,255],[9,7]]);
      assert.deepEqual(trace.slice(4,97).flat(),level[0]===4?[[7,level[3]],[9,135]]:[]);
      const window=renderWindows(engine,trace);
      assert(window(1,3).ac>0.01);
      if(level[1]===17){
        assert.equal(window(6,14).ac,0);
        assert.equal(window(17,25).ac,0);
      }else{
        assert(window(6,14).ac>0.24);
        if(level[3]===0)assert.equal(window(17,25).peak,0);
        else assert(window(17,25).ac>0.24);
      }
    }
  }finally{engine.dispose();}
});

test('held CH2 moves right to left without another note trigger',async()=>{
  const engine=await outputEngine(44100);
  try{
    const calls=compilePulseFlow(traceFlow(Uint8Array.of(230,1,144,230,2,158,255),0x5000),{
      volume:{address:0x5100,bytes:Uint8Array.of(255,240)},
      vibrato:{address:0x5200,bytes:Uint8Array.of(255,0)}});
    engine.reset();
    for(const [r,v] of [[22,128],[20,119],[21,255],[6,128]])engine.writeGameboyApu(r,v);
    assert.deepEqual(calls[9],[[21,253]]);
    const frame=i=>Math.round(i*70224*44100/4194304);
    for(let i=1;i<17;i++){
      for(const [r,v] of calls[i])engine.writeGameboyApu(r,v);
      const {left,right}=engine.processFrames(frame(i)-frame(i-1));
      const [silent,active]=i<9?[left,right]:[right,left];
      // The first output frame at a route change may straddle both states.
      assert(silent.subarray(i===9?1:0).every(x=>x===0));
      assert(active.some(x=>Math.abs(x)>0.01));
    }
  }finally{engine.dispose();}
});

import {createChannelApu} from './chip_output.js';

test('Mixer · all 16 mute combinations preserve APU stereo routing and phase',async()=>{
  let instances=0;
  const split=await createChannelApu(()=>{instances++;return outputEngine(44100);});
  assert.equal(instances,1);
  const ref=await outputEngine(44100);
  try{
    split.reset();
    ref.reset();
    const writes=[[22,128],[20,117],[21,255],[1,128],[2,240],[4,134],
      [6,64],[7,192],[9,135],[32,255],[10,128],[12,32],[14,134],
      [17,240],[18,35],[19,128]];
    for(const [r,v] of writes){
      ref.writeGameboyApu(r,v);
      split.writeGameboyApu(r,v);
    }
    for(let mask=0;mask<16;mask++){
      if(mask===8){
        ref.writeGameboyApu(21,0x5a);
        split.writeGameboyApu(21,0x5a);
      }
      const parts=[];
      split.render({copyToChannel(pcm,i){parts[i]=pcm.slice();}},1024,0);
      if(!mask)assert.ok(parts.length===8&&parts.every(pcm=>pcm.some(Boolean)));
      for(let i=0;i<4;i++)ref.setChannelMuted(i,!!(mask&(1<<i)));
      const {left,right}=ref.processFrames(1024);
      for(let side=0;side<2;side++){
        const expected=side?right:left;
        for(let t=0;t<expected.length;t++){
          let sum=0;
          for(let i=0;i<4;i++)if(!(mask&(1<<i)))sum+=parts[2*i+side][t];
          assert.ok(Math.abs(sum-expected[t])<1e-6);
        }
      }
    }
  }finally{ref.dispose();split.dispose();}
});

test('Stereo uses one APU and applies channel mutes at reset',async()=>{
  let count=0;
  const apu=await createChannelApu(()=>{count++;return outputEngine(44100);},false);
  try{
    assert.equal(count,1);
    assert.equal(apu.outputs,2);
    for(const [muted,audible] of [[[true],true],[[false,true],false],[[],true]]){
      apu.reset(muted);
      for(const [r,v] of [[22,128],[20,119],[21,255],[6,64],[7,192],[9,135]])apu.writeGameboyApu(r,v);
      const parts=[];
      apu.render({copyToChannel(pcm,i){parts[i]=pcm.some(Boolean);}},1024,0);
      assert.deepEqual(parts,[audible,audible]);
    }
  }finally{apu.dispose();}
});
