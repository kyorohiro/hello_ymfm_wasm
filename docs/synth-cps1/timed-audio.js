// SPDX-License-Identifier: BSD-3-Clause
import {createRegisterTimedProcessor} from '../js/register_timed_processor.js';
import {planTools} from './timed-plan.js';

// A single-chip sequence can change the tempo of an already running
// effect on the opposite chip. Both worklets need every sequence trigger.
let directId=0;
export function postEffect5(fm,oki,fx){
  if(fx.record)fx={...fx,directId:++directId};
  fm.postMessage({commands:[],fmEffect5:fx});
  oki.postMessage({commands:[],effect5:fx});
}

export function createChipTimeline(chip,write,release,port){
  const timeline=createRegisterTimedProcessor({
    nowFrame:()=>currentFrame,sampleRate,write,release,defaultOwner:chip,
    checkAvailable:()=>{},reportError:({message})=>port.postMessage({scheduleFailure:message}),
  },planTools(chip));
  return {
    render:timeline.render,
    receive(data,replyPort=port){
      if(data.clearTimeline){timeline.clear();return true;}
      if(!data.timedRequest)return false;
      const reply={timedReply:data.timedRequest};
      try{reply.value=timeline.request(data.payload);}catch(error){reply.failure=error.message;}
      replyPort.postMessage(reply);return true;
    },
  };
}

// SF2CE effects-only scans. A preceding automatic start takes 468
// more Z80 clocks than visiting a still-busy voice (VERIFICATION.md).
export function sf2ceLoopClocks(voice, precedingStarts, scanPhase=1, fadeCommand=null, carry=false) {
  return 934 + 1444*(voice-1) + 468*precedingStarts + (scanPhase===0 ? updateCost(fadeCommand,carry) : 0);
}

function updateCost(command,carry) {
  // The final update also clears $D038 at $00E2 before visiting V1.
  if(command!==0xf8 && command!==0xf9)return 158;
  return (command===0xf8 ? 318 : 319)+(carry ? 22 : 0);
}

// Minimum poll-to-poll work, including one timer service. Timer A stays
// periodic: a late poll shortens the remaining wait for the following one.
export const sf2cePeriod=14336;
// SF2CE post-END group stop latched between the two automatic starts.
// Measured from the next nominal OKI poll, not from the host request.
export const sf2ceGroupStopOffset=1856;
// Post-END $0044 reads occurred 13849..13891 clocks after the return
// poll. Use the midpoint for the worklet's fractional frame countdown.
export const sf2ceLatchLead=sf2cePeriod-13870;
export function sf2ceStopDelay(remainingClocks) {
  return remainingClocks+sf2ceGroupStopOffset+(remainingClocks<sf2ceLatchLead?sf2cePeriod:0);
}
export function nextLatch(elapsed,late) {
  // Lateness counts CPU work. Timer service also consumed wall time
  // before this poll, so restore it before locating the next read.
  const offset=late+serviceDelay(late)+sf2ceLatchLead;
  return Math.ceil((elapsed+offset)/sf2cePeriod)*sf2cePeriod-offset;
}

// The first read of a changed command costs 115 additional clocks.
// Subsequent reads of the same command do not repeat that work.
export function sf2ceRetryShift(elapsed,trigger,late=0) {
  return trigger>nextLatch(elapsed,late)?115:0;
}

// Returning loops on an FM attack or its recovery scans. Timer reads continue
// during an overrun, but dispatch waits for a scan boundary. The
// following ordinary scans visit the still-busy effect without starting it.
export function sf2ceOverrunStopDelay(remaining,group,mask,poll,late=0,phase=0,nextGroup) {
  return sf2ceDispatch(remaining,group,mask,poll,late,phase,nextGroup).delay;
}

export function sf2ceDispatch(remaining,group,mask,poll,late=0,phase=0,nextGroup) {
  const elapsed=poll.interval-remaining;
  const read=nextLatch(elapsed,late);
  let end=poll.interval;
  let step=1;
  for(;step<=3 && end<read;step++){
    const next=(phase+step)&3;
    const update=!next && nextGroup;
    poll=sf2cePoll(update || group,next,mask,0,!!update,poll.late);
    end+=poll.interval;
  }
  return {delay:end-elapsed+sf2ceGroupStopOffset,phase:(phase+step)&3};
}

// SF2CE one-shot interrupting four loops during a dense FM attack.
// Positions are wall clocks from the current poll. The dispatcher
// visits preceding busy slots and their FM neighbours before Stop.
export function sf2ceReplacementTiming(boundary,group,equal,late,phase,next,extra=0){
  const {voice,music,retryClocks}=group;
  // The dispatch pass itself can be the next music tick.
  const update=phase===0;
  const earlier=update ? updateCost(group.fadeCommand,group.fadeCarry)+(next?.music?.update ?? music.waiting) : music.ordinary;
  const retry=retryClocks+(update ? next?.music?.retry ?? music.retryWait : 0);
  const stop=boundary+extra+(equal?6:-50)+1496*(voice-1)+earlier;
  const start=stop+160;
  // Recovery polls begin off the nominal timer grid.
  const offset=late+serviceDelay(late);
  const service=(Math.floor((boundary+offset)/sf2cePeriod)+1)*sf2cePeriod-offset-570-395;
  return [stop,start,start+retry].map(t=>t+(t>=service?570:0));
}

// Priorities above the saved loop, separate reads, one dispatch pass.
// Each read pays for looking up its target, even if a later request
// supersedes that slot. Only actual earlier starts add 324 clocks.
export function sf2ceEffectBurst(boundary,requests){
  const latest=new Map();
  let work=1176*(requests.length-1);
  for(const request of requests){
    const voice=request.group.voice;
    work+=52*(voice-1);
    // A lower-priority request still consumes dispatch time.
    if(!request.commands.length)work-=148;
    else latest.set(voice,request);
  }
  const writes=[...latest.values()].sort((a,b)=>a.group.voice-b.group.voice).map((request,i)=>{
    const group=request.group;
    // Single-effect timing already includes its own lookup.
    const extra=work-52*(group.voice-1)+324*i;
    return {...request,times:sf2ceReplacementTiming(boundary,group,false,0,1,null,extra)};
  });
  // The pending dispatch delays the next busy read. Starting each
  // winning slot then extends the following scan (not the current one).
  return {writes,dispatchWork:1176+work,startWork:324*writes.length};
}

// SF2CE: two distinct latch reads during a dense attack. Costs
// include the second read. Only the four-loop V4 -> V1/V4 paths have
// been measured. The first request outranks the saved loop.
export function sf2ceJointEffects(boundary,first,second,poll,read){
  const same=first.group.voice===second.group.voice;
  const accepted=second.commands.length>0;
  const timed=(request,extra)=>({...request,times:sf2ceReplacementTiming(
    boundary,request.group,request.equal,0,1,null,extra)});
  if(read>=poll.interval){
    // The first request has already been dispatched. Timer service
    // may still delay its writes, but the second cannot cancel them.
    const initial=timed(first,0);
    initial.times=initial.times.map(t=>t+(t>read?115:0));
    if(!accepted)return [initial];
    // Measured first dispatch poll relative to the $F2 reference.
    // The first start adds 324 clocks to that scan. A later read
    // can require another ordinary pass before dispatch.
    const pass=sf2cePoll(first.group,1,15,0,false,poll.late,324);
    let delay=pass.interval;
    if(read>=boundary-524+delay)
      delay+=sf2cePoll(first.group,2,15,0,false,pass.late).interval;
    const stop=boundary-50+delay+1332+(second.equal?56:0)
      +1496*(second.group.voice-1)+second.group.music.ordinary;
    return [initial,{...second,times:[stop,stop+160,stop+160+second.group.retryClocks]}];
  }
  if(same)return [accepted ? timed(second,1332) : timed(first,1184)];
  if(!accepted)return [timed(first,1028)];
  return [timed(second,1332),timed(first,1500+(second.equal?56:0))];
}

export function sf2ceScanClocks(group,phase,mask,starts,fresh,late,extra=0,aligned=false) {
  const scan=group.music?.scan;
  let work=6463+468*starts+extra;
  for(let bits=mask;bits;bits>>>=1)work+=111*(bits&1);
  if(!phase)work+=updateCost(group.fadeCommand,group.fadeCarry);
  if(scan)work+=phase ? scan.ordinary : fresh ? scan.update : scan.waiting;
  if(!aligned)return Math.max(work,sf2cePeriod-late);
  // Idle passes take 42 clocks. Relative to the nominal poll grid,
  // the first eligible pass lands between -21 and +20 clocks.
  const idle=Math.max(0,Math.ceil((sf2cePeriod-late-work-21)/42));
  return work+idle*42;
}

// Lateness is CPU work in excess of the budget, excluding extra timer
// services. Convert to wall time only at event boundaries. The phase
// estimate is specific to the SF2CE poll site (see VERIFICATION.md).
function serviceDelay(work) {
  return 570*Math.floor((work+395)/(sf2cePeriod-570));
}

export function sf2cePoll(group,phase,mask,starts,fresh,late,extra=0,options) {
  // A newly latched request is dispatched after the idle loop exits.
  const work=sf2ceScanClocks(group,phase,mask,starts,fresh,late,extra,options?.aligned)+(options?.dispatch ?? 0);
  const next=late+work-sf2cePeriod;
  return {interval:work+serviceDelay(next)-serviceDelay(late),late:next};
}

// Empty effect slots take 111 fewer clocks. An odd FM neighbour
// intervenes only before the retry, earlier FM pairs delay both writes.
export function sf2ceLoopTiming(group,precedingStarts,phase,mask,fresh,late=0,manual=false) {
  const {voice,music}=group;
  let clocks=sf2ceLoopClocks(voice,precedingStarts,phase,group.fadeCommand,group.fadeCarry);
  let retry=group.retryClocks ?? 719;
  for(let i=0;i<voice-1;i++)if(!(mask & (1<<i)))clocks-=111;
  if(music) {
    clocks+=phase ? music.ordinary : fresh ? music.update : music.waiting;
    if(!phase)retry+=fresh ? music.retry : music.retryWait;
  }
  // Manual request uses a shorter path before the first pair.
  if(manual)clocks-=188;
  const atTrigger=serviceDelay(late+clocks);
  return {clocks:clocks+atTrigger-serviceDelay(late),
    retry:retry+serviceDelay(late+clocks+retry)-atTrigger};
}

// SF2CE only. Cumulative work since the first OKI write, in Z80 clocks.
// Timer A expires every 14336 clocks. Each service consumes 570 of them.
// The starting phase is an estimate unless supplied by a captured trace.
// See sequencer/VERIFICATION.md, SF2CE mixed commands and timer phase.
export function sf2ceElapsed(work,commands,phase) {
  if(phase===undefined) {
    const stop=!(commands[0]&128);
    const mask=stop ? commands[0]>>3 : commands[1]>>4;
    phase=(stop?2200:2320)+1333*Math.max(0,Math.log2(mask || 1));
  }
  const services=Math.max(0,1+Math.floor((phase+work-13936)/(14336-570)));
  return work+570*services;
}

// The two sequence endpoints share one AudioContext. Anchor absolute
// score milliseconds once, so a burst of late page callbacks keeps its
// original spacing. Keyboard and single-step writes bypass this clock.
export function sequenceClock(context){
  let anchor,base,pausedAt,lastMs,held=0,glideEnd=0;
  const now=()=>Math.round(context.currentTime*context.sampleRate);
  return {
    planned:ms=>base===undefined ? undefined : Math.round(base+ms*context.sampleRate/1000),
    frame(ms,writes=[],okiIdleGap=false){
      if(!Number.isFinite(ms))return;
      const offset=ms*context.sampleRate/1000;
      const current=pausedAt??now();
      if(base===undefined)anchor=base=current+Math.round(context.sampleRate*0.05)-offset;
      // After a host stall, move only the unsent suffix, keeping even
      // short gate intervals intact. Reserve two render quanta for transit.
      if(ms!==lastMs){
        // Repay lateness only at a new attack after an idle gap. Keep
        // at least one driver update between previously sent audio and it.
        if(!held && base>anchor && (okiIdleGap || writes.some(w=>w.fmRecoveryAllowed))){
          const spare=Math.max(0,ms-lastMs-16)*context.sampleRate/1000;
          base=Math.max(anchor,base-spare,Math.min(base,glideEnd-offset));
        }
        base=Math.max(base,current+256-offset);
      }
      for(const {register,value} of writes)if(register===8){
        const bit=1<<(value&7);
        held=value&120 ? held|bit : held&~bit;
      }
      // A closed gate can still have scheduled KC/KF updates. Leave
      // a full driver step after the last pair before the next attack.
      for(const {register,glide} of writes)if(glide){
        // The reservation protects this key through its queued release.
        if(glide.some(pair=>pair[2]))held&=~(1<<(register-40));
        glideEnd=Math.max(glideEnd,base+offset+(glide.length+1)*16*context.sampleRate/1000);
      }
      lastMs=ms;
      return Math.round(base+offset);
    },
    pause(paused){
      if(paused){pausedAt??=now();return 0;}
      if(pausedAt===undefined)return 0;
      const shift=now()-pausedAt;
      if(base!==undefined){base+=shift;anchor+=shift;glideEnd+=shift;}
      pausedAt=undefined;
      return shift;
    },
    reset(){anchor=base=pausedAt=lastMs=undefined;held=0;glideEnd=0;}
  };
}

// SF2CE plain attacks following REST, relative to the first reset.
// Channels are zero based. SF2CE sends an OKI start before the odd
// FM track and retries after it. Count only repeated select/start pairs.
// See VERIFICATION.md, Multiple phase resets in one update.
export function resetTiming(channels,commands=[],timeMs,tiedLead=false){
  const extra=new Uint32Array(8);
  let pendingStop=0, started=0;
  for(let i=0;i+3<commands.length;){
    // The last byte of a previous start may look like a Stop. Consume
    // commands at their own boundaries before testing the voice bit.
    const select=commands[i++];
    if(!(select&128)){
      pendingStop=select;
      continue;
    }
    const stop=pendingStop;
    pendingStop=0;
    const start=commands[i++], mask=start>>4;
    if(select!==commands[i] || start!==commands[i+1] || ![1,2,4,8].includes(mask))continue;
    started|=mask;
    const odd=2*Math.log2(mask);
    // A matching Stop adds 44 clocks before the first select/start.
    extra[odd]+=1059+(stop===(mask<<3)?44:0);
    extra[odd+1]+=53;
    i+=2;
  }
  for(let ch=1;ch<8;ch++)extra[ch]+=extra[ch-1];
  const pair=ch=>ch>>1;
  const skipped=(a,b)=>494*(b-a-1)+345*(pair(b)-pair(a));
  // The timer register write occurs during service. Use the existing
  // SF2CE phase estimate for a possible interrupt between pulse edges.
  let firstTimer=4600-skipped(0,channels[0])-extra[channels[0]];
  // FM1 held, FM2–8 attacking, all four OKI starts. The first scan
  // after setup can run late. Limit the measured phases to this layout.
  if(channels.length===7 && channels.every((ch,i)=>ch===i+1) && started===15){
    const phase={48:6327,96:tiedLead?3542:3498,192:3498,384:3517}[timeMs];
    if(phase!==undefined)firstTimer=phase-(extra[1]-1112);
  }
  // Six FM tracks leave less backlog. At update 3 the first timer
  // write follows FM3 instead of preceding it (SF2CE repeat probe).
  if(timeMs===48 && started===15 && channels.length===5 && channels.every((ch,i)=>ch===i+1))
    firstTimer=10398-(extra[1]-1112);
  // Seven FM tracks at update 3 place the fourth service before FM7.
  if(timeMs===48 && started===15 && channels.length===6 && channels.every((ch,i)=>ch===i+1))
    firstTimer=1474-(extra[1]-1112);
  let service=firstTimer-395, clocks=0;
  return channels.map((ch,i)=>{
    if(i){
      const previous=channels[i-1];
      clocks+=7992+(ch>previous?skipped(previous,ch)+extra[ch]-extra[previous]:0);
      while(clocks>=service){
        clocks+=570;
        service+=sf2cePeriod;
      }
    }
    return {offset:clocks,width:clocks+144>=service?714:144};
  });
}

// Keep the logical trace unchanged. Only sequencer batches need timing
// for the SF2CE Key On / reset / release sequence.
export function postFmSequence(port,writes,frame,okiCommands,timeMs,tiedLead=false){
  const attacks=[];
  const batch=writes.map(({register,value,gateMs,glide,owner5,patch5},i)=>{
    const command={method:'writeRegister',args:[register,value]};
    if(owner5!==undefined)Object.assign(command,{owner5,patch5});
    if(glide && Number.isFinite(frame))command.glide=glide;
    if(gateMs && Number.isFinite(frame))command.gateMs=gateMs;
    if(register===1 && value===0 && writes[i-1]?.register===1 && writes[i-1].value===2){
      command.lfoClocks=144;
      const key=writes[i-2];
      if(key?.register===8 && (key.value&120))attacks.push({index:i-2,ch:key.value&7});
    }
    return command;
  });
  if(attacks.length<2)return postSequence(port,batch,frame);
  const timing=resetTiming(attacks.map(a=>a.ch),okiCommands,timeMs,tiedLead);
  attacks.forEach(({index},i)=>batch[index+2].lfoClocks=timing[i].width);
  // Keep each NOTE's TL/KC/KF writes with its Key On when present.
  const starts=attacks.map(({index,ch})=>
    [96,104,112,120,40,48].every((r,j)=>writes[index-6+j]?.register===r+ch)?index-6:index);
  const groups=batch.slice(0,starts[1]);
  for(let i=1;i<starts.length;i++){
    groups.push({method:'deferFm',clocks:timing[i].offset,batch:batch.slice(starts[i],starts[i+1])});
  }
  postSequence(port,groups,frame);
}

export function postSequence(port,data,frame){
  port.postMessage(Number.isFinite(frame) ? {sequenceFrame:frame,batch:data} : data);
}

// At scheduled score END, retire effect loops without resetting the chip.
// An explicit Stop cancels pending batches and cuts all four voices.
export function endOkiSequence(port,frame,epoch){
  if(Number.isFinite(frame))postSequence(port,{commands:[],endSequence:true},frame);
  else postSequence(port,{commands:[0x78],epoch});
}

// Only used on dedicated sequencer nodes. Split the output quantum at
// score boundaries; the normal register timeline still owns other nodes.
export class SequenceQueue {
  pending=[];
  receive(data,paused,apply){
    if(Number.isSafeInteger(data.sequenceFrame)){
      this.pending.push(data);
      return true;
    }
    if(data.sequenceShift)for(const event of this.pending)event.sequenceFrame+=data.sequenceShift;
    if(data.method==='allNotesOff' || 'epoch' in data)this.pending.length=0;
    if(this.pending.length && (Array.isArray(data) || data.commands)){
      // An interactive effect/stop must not be overtaken by an earlier
      // score batch. A paused step advances frozen state without rendering.
      if(paused){
        while(this.pending.length)apply(this.pending.shift().batch);
      }else{
        this.pending.push({sequenceFrame:this.pending.at(-1).sequenceFrame,batch:data});
        return true;
      }
    }
    return false;
  }
  render(offset,length,apply,render){
    const end=offset+length;
    while(this.pending.length){
      const {sequenceFrame,batch}=this.pending[0];
      const at=sequenceFrame-currentFrame;
      if(at>=end)break;
      if(at>offset){render(offset,at-offset);offset=at;}
      this.pending.shift();
      apply(batch);
    }
    render(offset,end-offset);
  }
}
