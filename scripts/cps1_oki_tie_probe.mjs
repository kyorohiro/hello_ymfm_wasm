// SPDX-License-Identifier: BSD-3-Clause
// Original four-track scores and one-shot effects for the local MAME runner.
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {PlaybackClock} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {dispatchTick} from '../docs/synth-cps1/sequencer/dispatch.js';
import {OkiSlots425} from '../docs/synth-cps1/sequencer/oki-audition.js';

function tieTrial(early,voice,length,tied=true) {
  const base=early?0x1f16:0x23b6, version=early?'2.00':'4.25';
  const phrases=[1,2,3,4], bit=1<<(voice-1);
  const okiInstrumentTable=Uint8Array.from([0,...phrases].flatMap(i=>[128,i,0,0]));
  const notes=[];
  for(let i=1;i<=6;i++){
    // Arm at 3 and 9. Clear the persistent SF2CE flag at 6 and 12.
    if(tied && (i===1 || i===3 || (!early && (i===2 || i===4)))) notes.push('TOGGLE_TIE');
    notes.push('NOTE '+(12+i)+', 1');
  }
  const lines=phrases.flatMap(v=>['TRACK OKI'+v,'TEMPO 256','INSTR '+v,'VOL 6','REST 1',...notes,'REST 1','END']);
  const bytes=assembleSong(lines.join('\n'),{base,version}), patch={};
  const put=(addr,data)=>data.forEach((b,i)=>patch[addr+i]=b);
  put(base,bytes);
  if(!early) put(0x2222,okiInstrumentTable);
  put(early?0x1e8f:0x228a,early?[128,5,0,bit,8]:[128,5,16*bit,1]);
  const score=Cps1Score.fromBinary(bytes,{base,version,okiInstrumentTable});
  const clock=new PlaybackClock(early), slots=early?null:new OkiSlots425();
  const expected=[], flags=[], end=20;
  // Measured update boundaries at 256. Do not infer general sample timing.
  const release=length===200 ? (early?7:8) : 11;
  for(let u=0;u<=end;u++){
    const owned=u>4 && u<=release;
    const frame=clock.advance(score,{live:true,effectMask:owned?bit:0});
    if(frame.fault) throw Error(frame.fault.message);
    const emit=commands=>commands.forEach(b=>expected.push([u,b]));
    for(const [,group] of dispatchTick(frame,new Set(),version,phrases,1,0,slots)) emit(group.commands);
    if(u===4) emit(early?[8*bit,133,16*bit]:slots.effect(voice,5));
    if(u===release && slots) slots.poll(slots.sent(),slots.busy & ~bit);
    flags.push(Object.values(score.getState().tracks).map(t=>t.noteFlags));
  }
  return {early,voice,length,tied,patch,expected,flags,end,release,lengths:[2048,2048,2048,2048,length]};
}

const cases=[];
for(const early of [true,false]) for(const length of [200,400]) {
  for(let v=1;v<=4;v++) cases.push(tieTrial(early,v,length));
  cases.push(tieTrial(early,1,length,false));
}
console.log(JSON.stringify(cases));
