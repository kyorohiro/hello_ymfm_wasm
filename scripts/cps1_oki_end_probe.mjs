// SPDX-License-Identifier: BSD-3-Clause
// Synthetic music and an optional one-shot on the first track to finish.
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {PlaybackClock} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {dispatchTick} from '../docs/synth-cps1/sequencer/dispatch.js';
import {OkiSlots200,OkiSlots425} from '../docs/synth-cps1/sequencer/oki-audition.js';

function trial(early,voice,loop,tie,stagger,effect){
  const version=early?'2.00':'4.25',base=early?0x1f16:0x23b6;
  const phrases=[1,2,3,4], bit=1<<(voice-1);
  const okiInstrumentTable=Uint8Array.from([0,...phrases].flatMap(i=>[128,i,0,0]));
  const lines=phrases.flatMap(v=>['TRACK OKI'+v,'TEMPO 256','INSTR '+v,'VOL 6','REST 1',
    ...(tie?['TOGGLE_TIE']:[]),'again:','NOTE 13, 1',
    ...(loop?['LOOP 0, 1, again']:[]),
    ...(stagger && v!==voice?['REST 3']:[]),'END']);
  const bytes=assembleSong(lines.join('\n'),{base,version}), patch={};
  const put=(addr,data)=>data.forEach((b,i)=>patch[addr+i]=b);
  put(base,bytes);
  if(!early)put(0x2222,okiInstrumentTable);
  put(early?0x1e8f:0x228a,early?[128,5,0,bit,8]:[128,5,16*bit,1]);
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
    if(effect && u===4)emit(slots.effect(voice,5,{priority:early?8:1}));
  }
  return {early,voice,loop,tie,stagger,effect,patch,expected,ends,endPC,lengths:[2048,2048,2048,2048,2048]};
}

const cases=[];
for(const early of [true,false])for(const loop of [false,true])for(const tie of [false,true])
  for(const stagger of [false,true])for(const effect of [false,true])
    for(const voice of stagger||effect?[1,2,3,4]:[1])cases.push(trial(early,voice,loop,tie,stagger,effect));
console.log(JSON.stringify(cases));
