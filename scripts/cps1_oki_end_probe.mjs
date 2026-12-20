// SPDX-License-Identifier: BSD-3-Clause
// Synthetic music and an optional effect on the first track to finish.
import {sf2ceLoopTiming,sf2cePeriod,sf2ceGroupStopOffset,sf2ceLatchLead,sf2ceStopDelay} from '../docs/synth-cps1/timed-audio.js';
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {PlaybackClock} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {dispatchTick} from '../docs/synth-cps1/sequencer/dispatch.js';
import {OkiSlots200,OkiSlots425} from '../docs/synth-cps1/sequencer/oki-audition.js';

const mixed=process.argv.includes('--stop-mixed');
const latch=process.argv.includes('--stop-latch');
const complete=latch || process.argv.includes('--stop-complete');
const joint=complete || mixed || process.argv.includes('--stop-joint');
const loadStop=joint || process.argv.includes('--stop-load');
const retryStop=loadStop || process.argv.includes('--stop-retry');
const boundary=retryStop || process.argv.includes('--stop-boundary');
const stopPending=boundary || process.argv.includes('--stop-pending');
const interrupted=stopPending || process.argv.includes('--interrupt-effects');
const multi=interrupted || process.argv.includes('--multi-effects');
const looping=multi || process.argv.includes('--loop-effects');
function trial(early,voice,loop,tie,stagger,effect,voices=[voice],interruptBytes=0,stopPhase='before',returnMask=0){
  const version=early?'2.00':'4.25',base=early?0x1f16:0x23b6;
  const phrases=[1,2,3,4];
  const okiInstrumentTable=Uint8Array.from([0,...phrases].flatMap(i=>[128,i,0,0]));
  const lines=phrases.flatMap(v=>['TRACK OKI'+v,'TEMPO 256','INSTR '+v,'VOL 6','REST 1',
    ...(tie?['TOGGLE_TIE']:[]),'again:','NOTE 13, 1',
    ...(loop?['LOOP 0, 1, again']:[]),
    ...(multi?['REST 2']:[]),
    ...(stagger && v!==voice?['REST 3']:[]),'END']);
  const bytes=assembleSong(lines.join('\n'),{base,version}), patch={};
  const put=(addr,data)=>data.forEach((b,i)=>patch[addr+i]=b);
  put(base,bytes);
  if(!early)put(0x2222,okiInstrumentTable);
  const type=looping?129:128;
  function record(v,i,type,priority){
    const bit=1<<(v-1),addr=early?0x1e8f+5*i:0x228a+4*i;
    if(multi)put((early?0x104d:0x1150)+2*i,[addr>>8,addr&255]);
    put(addr,early?[type,5+i,0,bit,priority]:[type,5+i,16*bit,priority]);
  }
  // Reserve phrase 7 and update 7 for the interruption.
  const indices=voices.map((_,i)=>loadStop && i>=2?i+2:i);
  voices.forEach((v,i)=>record(v,indices[i],type,early?8:1));
  if(interruptBytes)record(voice,2,128,10);
  const score=Cps1Score.fromBinary(bytes,{base,version,okiInstrumentTable});
  const clock=new PlaybackClock(early),slots=early?new OkiSlots200():new OkiSlots425();
  const expected=[],ends=[],endPC=[],audible=new Set();
  while(!score.ended){
    const frame=clock.advance(score,{live:true,effectMask:slots.mask});
    if(frame.fault)throw Error(frame.fault.message);
    const u=frame.timeMs/16;
    const emit=commands=>commands.forEach(b=>expected.push([u,b]));
    for(const [row,group] of dispatchTick(frame,audible,version,phrases,1,0,early?null:slots)){
      emit(group.commands);
      if(row.mnemonic==='END'){
        const index=Number(row.slot.slice(3))-1;
        ends[index]=u;
        endPC[index]=row.pc;
      }
    }
    if(interruptBytes && u===7)emit(slots.effect(voice,7,{priority:10}));
    const i=indices.indexOf(u-4);
    if(effect && i>=0)emit(slots.effect(voices[i],5+indices[i],{loop:looping,priority:early?8:1}));
  }
  const idleMask=joint?(returnMask || slots.mask):1<<(voice-1);
  const returning=voices.filter(v=>idleMask & (1<<(v-1))).sort((a,b)=>a-b);
  let timing;
  if(stopPending){
    const restart=interruptBytes===440?15:14;
    if(loadStop){
      const pairs=returning.map((v,i)=>{
        const {clocks,retry}=sf2ceLoopTiming({voice:v},i,restart===14?1:0,slots.mask,false);
        return [clocks,clocks+retry];
      });
      timing={pairs,pollToRetry:pairs[0][1],pollToStop:sf2cePeriod+sf2ceGroupStopOffset,sf2ceLatchLead,sf2ceStopDelay};
    }
    if(retryStop || stopPhase==='late' || stopPhase==='after'){
      for(const group of slots.poll(slots.sent(),15 ^ idleMask))
        for(const byte of group.commands)expected.push([restart,byte]);
    }
    const stopUpdate=retryStop?restart:{before:13,marker:14,late:14,after:15}[stopPhase];
    for(const byte of slots.stop())expected.push([stopUpdate,byte]);
    if(slots.hasLoops || slots.poll(slots.sent(),0).length)throw Error('Stopped loop resumed');
  }else if(looping){
    // Poll at the measured idle boundaries for the 2048-byte test sample.
    const polls=voices.flatMap((v,i)=>{
      const first=i===0 && interruptBytes ? (interruptBytes===400?14:19) : 38+i;
      const times=[];
      for(let u=first;u<103;u+=34)times.push([u,v]);
      return times;
    });
    for(const [u,v] of polls.sort(([a],[b])=>a-b)){
      for(const group of slots.poll(slots.sent(),slots.mask & ~(1<<(v-1))))
        for(const byte of group.commands)expected.push([u,byte]);
    }
    for(const byte of slots.stop())expected.push([103,byte]);
  }
  const result={joint,returning,timing,loadStop,stopPhase,stopPending,interruptBytes,voices,looping,early,voice,loop,tie,stagger,effect,patch,expected,ends,endPC,lengths:interruptBytes?[...Array(6).fill(2048),interruptBytes,...(loadStop?[2048,2048,2048]:[])]:Array(4+voices.length).fill(2048)};
  if(joint){
    const shift=interruptBytes===440?45:0;
    // Leave busy companions at 2048 bytes. Shorter samples expire together.
    for(const [i,length] of [520,336,258].entries())
      if(returning.includes(voices[i+1]))result.lengths[indices[i+1]+4]=length+shift;
  }
  return result;
}

const cases=[];
if(complete){
  for(const bytes of [400,440])for(let mask=1;mask<16;mask++){
    const voices=[1,2,3,4].filter(v=>mask & (1<<(v-1)));
    for(const phase of latch?['preLatch','postLatch']:['complete']){
      const base=trial(false,voices[0],false,false,false,true,voices,bytes,phase);
      if(latch){
        const remaining=sf2ceLatchLead+(phase==='preLatch'?59:-40);
        base.timing.pollToStop=sf2cePeriod-remaining+sf2ceStopDelay(remaining);
      }
      cases.push({...base,stopIndex:voices.length-1});
    }
  }
}else if(joint){
  for(const bytes of [400,440])for(let mask=1;mask<16;mask++){
    const voices=[1,2,3,4].filter(v=>mask & (1<<(v-1)));
    for(let idle=mixed?1:mask;idle<=(mixed?mask-1:mask);idle++){
      if((mask & idle)!==idle || !(idle & (idle-1)))continue;
      for(const direction of [voices,[...voices].reverse()]){
        const target=direction.find(v=>idle & (1<<(v-1)));
        const order=[target,...direction.filter(v=>v!==target)];
        const base=trial(false,target,false,false,false,true,order,bytes,'middle',idle);
        for(let stopIndex=0;stopIndex<base.returning.length;stopIndex++)cases.push({...base,stopIndex});
      }
    }
  }
}else if(loadStop){
  for(const bytes of [400,440])for(let voice=1;voice<=4;voice++)for(let mask=1;mask<16;mask++){
    if(!(mask & (1<<(voice-1))))continue;
    const companions=[1,2,3,4].filter(v=>v!==voice && (mask & (1<<(v-1))));
    cases.push(trial(false,voice,false,false,false,true,[voice,...companions],bytes,'middle'));
  }
}else if(interrupted){
  for(const early of retryStop?[false]:[true,false])for(const bytes of boundary?[400]:[400,700])
    for(const voice of [1,2,3,4])for(const other of [0,1,2,3,4]){
      if(other===voice)continue;
      for(const phase of retryStop?['first','middle','last']:boundary?['before','marker','late','after']:['before'])
        cases.push(trial(early,voice,false,false,false,true,other?[voice,other]:[voice],bytes,phase));
    }
}else if(multi){
  for(const early of [true,false])for(let mask=1;mask<16;mask++){
    const voices=[1,2,3,4].filter(v=>mask & (1<<(v-1)));
    if(voices.length<2)continue;
    for(const order of [voices,[...voices].reverse()])
      cases.push(trial(early,order[0],false,false,false,true,order));
  }
}else for(const early of [true,false])for(const loop of [false,true])for(const tie of [false,true])
  for(const stagger of [false,true])for(const effect of looping?[true]:[false,true])
    for(const voice of stagger||effect?[1,2,3,4]:[1])cases.push(trial(early,voice,loop,tie,stagger,effect));
console.log(JSON.stringify(cases));
