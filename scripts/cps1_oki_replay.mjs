// SPDX-License-Identifier: BSD-3-Clause
import {observeReuse,reuseTotals} from './cps1_oki_reuse.mjs';
import {allocationTotals,observeAllocation} from './cps1_oki_allocation.mjs';
import {Oki6295AudioEngine} from '../docs/js/okim6295audioengine.js';

export function voiceTotals(){
  return {
    allocation:allocationTotals(),reuse:reuseTotals(),
    voices:Array.from({length:4},()=>({
      stops:0, stoppedBusy:0, requests:0, started:0, busy:0, empty:0,
      repeats:0, repeatBusy:0, repeatStarted:0, repeatAfterStop:0,
      closeStops:0, closeStoppedBusy:0, closeStarted:0, replacedDifferent:0,
      busyWithFreeSlot:0, startedOverSamePhrase:0,
      busySame:0, busyAttenuationChange:0, busyOther:0, firstDuplicate:0
    })),
    idleRanges:{}, comparedFrames:0, omittedPairs:0, duplicateDelay:{},multiVoiceStarts:0, zeroVoiceStarts:0, bankWrites:0, bankWritesWhileBusy:0
  };
}

// One fresh renderer per song. Keep command adjacency independent of ROM updates.
export function createVoiceReplay(clock, totals, songHash){
  const reuse=observeReuse(totals.reuse,songHash);
  const observe=observeAllocation(totals.allocation,songHash);
  const chip=new Oki6295AudioEngine({clock,outputSampleRate:44100});
  const accepted=Array(4);
  // Control run: defer select until its second byte and suppress only
  // identical requests targeting one already-playing voice.
  const control=new Oki6295AudioEngine({clock,outputSampleRate:44100});
  const blocks=[];
  let rendered=0, lastStop;
  return (event,sample,cmd)=>{
    if(!['okim6295-write','okim6295-rom-data','end'].includes(event.type)) return;
    while(rendered<sample){
      const count=Math.min(65536,sample-rendered);
      const full=chip.processFrames(count), filtered=control.processFrames(count);
      for(let i=0;i<count;i++){
        if(full.left[i]!==filtered.left[i] || full.right[i]!==filtered.right[i])
          throw Error('PCM differs at sample '+(rendered+i));
      }
      totals.comparedFrames+=count;
      rendered+=count;
    }
    if(event.type==='end') return;
    if(event.type==='okim6295-rom-data'){
      if(event.memorySize!==chip.rom.length) blocks.length=0;
      blocks.push([event.offset,event.offset+event.data.length]);
      control.loadOki6295Rom(event.data,event.offset,event.memorySize);
      chip.loadOki6295Rom(event.data,event.offset,event.memorySize);
      return;
    }
    const before=chip.readStatus()&15;
    if(event.register>=14 && event.register<=19){
      totals.bankWrites++;
      if(before) totals.bankWritesWhileBusy++;
    }
    const prior=cmd && chip.voices.map(v=>({sample:v.sample,cursor:v.cursor,attenuation:v.attenuation}));
    chip.writeOki6295(event.register,event.value);
    if(!cmd){
      if(event.register!==0) control.writeOki6295(event.register,event.value);
      return;
    }
    const target=cmd.voices[0]-1;
    if(cmd.kind==='start-request' && cmd.voices.length===1 && (before&(1<<target)) &&
       prior[target].sample===cmd.phrase && prior[target].attenuation===cmd.attenuation){
      totals.omittedPairs++;
    }else{
      if(cmd.kind==='start-request') control.writeOki6295(0,128|cmd.phrase);
      control.writeOki6295(0,event.value);
    }
    if(control.readStatus()!==chip.readStatus()) throw Error('Control status differs at '+sample);
    const after=chip.readStatus()&15;
    if(cmd.kind==='stop-request'){
      reuse(cmd,before);
      lastStop={before,prior};
      for(const voice of cmd.voices){
        const stats=totals.voices[voice-1], bit=1<<(voice-1);
        stats.stops++;
        if(before&bit) stats.stoppedBusy++;
        if(after&bit) throw Error('Target still busy after stop');
      }
      return;
    }
    if((after & ~before)!==0) reuse(cmd,before);
    if(cmd.voices.length>1) totals.multiVoiceStarts++;
    if(!cmd.voices.length) totals.zeroVoiceStarts++;
    for(const voice of cmd.voices){
      const i=voice-1, stats=totals.voices[i], bit=1<<i;
      const busy=!!(before&bit), started=!busy && !!(after&bit);
      stats.requests++;
      if(busy){
        stats.busy++;
        if(prior[i].sample!==cmd.phrase) stats.busyOther++;
        else if(prior[i].attenuation!==cmd.attenuation) stats.busyAttenuationChange++;
        else {
          stats.busySame++;
          if(accepted[i].duplicates++===0){
            stats.firstDuplicate++;
            const elapsed=sample-accepted[i].sample;
            totals.duplicateDelay[elapsed]=(totals.duplicateDelay[elapsed]??0)+1;
          }
        }
        if(before!==15) stats.busyWithFreeSlot++;
        const v=chip.voices[i];
        if(!(after&bit)||v.cursor!==prior[i].cursor||v.sample!==prior[i].sample||v.attenuation!==prior[i].attenuation)
          throw Error('Busy voice changed on start');
      }else if(started){
        accepted[i]={sample,duplicates:0};
        stats.started++;
        observe(cmd,before,lastStop?.before);
        if(prior.some((v,j)=>(before&(1<<j)) && v.sample===cmd.phrase)) stats.startedOverSamePhrase++;
      }else {
        stats.empty++;
        const {start,stop}=chip.sampleRange(cmd.phrase);
        const supplied=Array.from({length:6},(_,j)=>chip.romOffset(cmd.phrase*8+j))
          .every(addr=>blocks.some(([lo,hi])=>lo<=addr && addr<hi));
        const key=[voice,cmd.phrase,start,stop,supplied?'supplied':'incomplete'].join('/');
        totals.idleRanges[key]=(totals.idleRanges[key]??0)+1;
      }
      if(cmd.afterStop){
        stats.closeStops++;
        if(started) stats.closeStarted++;
        if(lastStop.before&bit){
          stats.closeStoppedBusy++;
          if(started && lastStop.prior[i].sample!==cmd.phrase) stats.replacedDifferent++;
        }
      }
      if(cmd.repeat){
        stats.repeats++;
        if(busy) stats.repeatBusy++;
        if(started) stats.repeatStarted++;
        if(cmd.repeatAfterStop) stats.repeatAfterStop++;
      }
    }
    lastStop=null;
  };
}
