// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {markerCalls,pulsePreview} from './timing.js';

// Synthetic alternating offsets with an optional one-shot zero-offset intro.
// Observe the CPU's low/high period pairs, not the APU's internal pitch.
export function checkVibratoTiming(start,legend){
  let cases=0;
  const waveBank=Uint8Array.from({length:16},(_,i)=>i*17);
  for(const tempo of [64,100,128,192,255])for(let length=0;length<13;length++)
    for(const delay of [0,1,4])for(const half of [1,2,5])for(const depth of [1,6,8,127]){
      const pitch=[...(delay?[delay,0]:[]),half,depth,half,256-depth,0,delay?2:0,82];
      const note=length<<4;
      const common=[0xe4,0,82,0xd3,note,255];
      const pulse=[0xe0,0,81,...common];
      const next=start([0xe7,tempo,...pulse],[255,130],pitch,{
        pulse,wave:[0xe8,0,85,0xe0,64,...common],waveBank
      });
      next();
      const end=markerCalls(tempo,[length])[1];
      const tag=JSON.stringify({tempo,length,delay,half,depth});
      const shifts=[];
      for(let call=1;call<=end;call++){
        const writes=next().filter(e=>e.register!==undefined);
        if(call===1&&legend)writes.splice(0,10);
        const pairs=[];
        for(const [i,{register:r,value}] of writes.entries()){
          if(![3,8,13].includes(r))continue;
          assert.equal(writes[i+1]?.register,r+1,tag);
          pairs.push([r,value,writes[i+1].value]);
        }
        if(call>1&&call<end)for(const [r,lo,hi] of pairs){
          if(r===8)shifts.push({call,delta:((hi<<8)|lo)-0x706});
        }
        const expected=[];
        if(call===1)expected.push([8,6,135],[3,6,135],[13,6,7]);
        if(call===end)expected.push([8,255,7],[8,255,7],[13,255,7]);
        else{
          const step=Math.floor((call-1)/3);
          if(step===0||(step>=delay&&(step-delay)%half===0)){
            const offset=step<delay?0:((step-delay)/half%2?-depth:depth);
            const p=0x706+offset;
            expected.push([[3,13,8][(call-1)%3],p&255,p>>8]);
          }
        }
        assert.deepEqual(pairs,expected,tag+' PLAY '+call);
      }
      const {summary}=pulsePreview(tempo,[note],{
        volume:{address:0x5100,bytes:Uint8Array.of(255,130)},
        vibrato:{address:0x5200,bytes:Uint8Array.from(pitch)}
      });
      const positive=shifts.filter(s=>s.delta>0);
      const deltas=shifts.map(s=>s.delta);
      assert.deepEqual(summary,{
        end,onset:positive[0]?.call??null,
        loop:positive.length>=2?positive[1].call-positive[0].call:null,
        min:shifts.length?Math.min(...deltas):null,max:shifts.length?Math.max(...deltas):null
      },tag);
      cases++;
    }
  return cases;
}
