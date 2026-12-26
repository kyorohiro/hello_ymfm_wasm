// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {markerCalls,pulsePreview,tempoWindows} from './timing.js';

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

// CH2 owns E7. All three tracks hold one note across the same boundaries.
export function checkTempoHolds(start,legend){
  let cases=0;
  const waveBank=Uint8Array.from({length:16},(_,i)=>i*17);
  for(const a of [64,100,128,192,255])for(const b of [32,99,128,201,255,0])
    for(let length=0;length<13;length++)for(const hold of [0x9e,0xce]){
      const notes=[length<<4,hold,0x8e];
      const tempos=[a,b,a];
      const pitch=[1,1,2,254,3,3,0,0,82];
      const common=[0xe4,0,82,0xd3];
      const pulse=[0xe0,0,81,...common];
      const reads=[];
      const next=start([0xe7,a,...pulse,notes[0],0xe7,b,hold,0xe7,a,0x8e,255],[255,130],pitch,{
        pulse:[...pulse,...notes,255],wave:[0xe8,0,85,0xe0,64,...common,...notes,255],waveBank,
        onRomRead(addr){if([0x5009,0x500c,0x500f,0x5010].includes(addr))reads.push(addr);}
      });
      next();
      const windows=tempoWindows(tempos,notes.map(n=>n>>4));
      const {events}=pulsePreview(tempos,notes,{
        volume:{address:0x5100,bytes:Uint8Array.of(255,130)},
        vibrato:{address:0x5200,bytes:Uint8Array.from(pitch)}
      });
      const updates=new Map(events.flatMap(e=>e.updates.map(u=>[u.call,u.writes])));
      const tag=JSON.stringify({tempos,notes});
      const steps=[0,0,0];
      const last=windows.at(-1);
      let index=0;
      for(let call=1;call<last.end;call++){
        if(call===windows[index+1]?.start)index++;
        reads.length=0;
        const writes=next().filter(e=>e.register!==undefined);
        if(call===1&&legend)writes.splice(0,10);
        assert.deepEqual(reads,call===windows[index].start?[0x5009+3*index]:[],tag+' reads '+call);
        const low=[3,13,8][(call-1)%3];
        const pairs=[];
        for(const [i,w] of writes.entries()){
          if(![3,8,13].includes(w.register))continue;
          assert.equal(writes[i+1].register,w.register+1);
          pairs.push([w.register,w.value,writes[i+1].value]);
        }
        if(call===1)assert.deepEqual(pairs.splice(0,3),[[8,6,135],[3,6,135],[13,6,7]]);
        const delta=call<windows[index].ready?null:[1,-2,null,3,null,null][steps[(call-1)%3]++%6];
        assert.deepEqual(pairs,delta===null?[]:[[low,6+delta,7]],tag+' PLAY '+call);
        const ch2=writes.filter(w=>w.register===8||w.register===9).map(w=>[w.register,w.value]);
        if(call===1)ch2.splice(0,2);
        assert.deepEqual(ch2,updates.get(call)?.filter(([r])=>r>=8)??[],tag+' CH2 '+call);
      }
      if(!last.stalled){
        reads.length=0;
        next();
        assert.deepEqual(reads,[0x5010],tag+' END');
      }
      cases++;
    }
  return cases;
}
