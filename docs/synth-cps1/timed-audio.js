// SPDX-License-Identifier: BSD-3-Clause
import {createRegisterTimedProcessor} from '../js/register_timed_processor.js';
import {planTools} from './timed-plan.js';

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
export function sf2ceLoopClocks(voice, precedingStarts, scanPhase=1, fadeCommand=null) {
  return 934 + 1444*(voice-1) + 468*precedingStarts + (scanPhase===0 ? updateCost(fadeCommand) : 0);
}

function updateCost(command) {
  // $D038 active, non-overflow update. $F8 complements the high byte.
  return command===0xf8 ? 318 : command===0xf9 ? 319 : 158;
}

// Minimum poll-to-poll work, including one timer service. Timer A stays
// periodic: a late poll shortens the remaining wait for the following one.
export const sf2cePeriod=14336;
export function sf2ceScanClocks(group,phase,mask,starts,fresh,late,extra=0,aligned=false) {
  const scan=group.music?.scan;
  let work=6463+468*starts+extra;
  for(let bits=mask;bits;bits>>>=1)work+=111*(bits&1);
  if(!phase)work+=updateCost(group.fadeCommand);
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
  let clocks=sf2ceLoopClocks(voice,precedingStarts,phase,group.fadeCommand);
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
