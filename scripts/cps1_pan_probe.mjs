// SPDX-License-Identifier: BSD-3-Clause
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {dispatchTick} from '../docs/synth-cps1/sequencer/dispatch.js';
import {demoFm200,demoFm425} from '../docs/synth-cps1/sequencer/fm-audition.js';
import {OkiSlots425} from '../docs/synth-cps1/sequencer/oki-audition.js';

function fixture(early, delayed=false) {
  const version=early?'2.00':'4.25', base=early?0x1f16:0x23b6;
  const bank=early?0x10db:0x1222;
  const table=early?demoFm200:demoFm425;
  const source=[];
  for(let ch=0;ch<8;ch++){
    source.push('TRACK FM'+(ch+1),'TEMPO 256','GATE 0','PAN '+(ch*32),'INSTR 0');
    for(let i=0;i<32;i++){
      const change='INSTR '+((i+1)%2);
      source.push('TOGGLE_TIE','NOTE 13, 1','PAN '+(32*ch+i));
      if(!delayed) source.push(change);
      source.push('TOGGLE_TIE','NOTE 14, 1');
      if(delayed) source.push(change);
    }
    source.push('REST 1','END');
  }
  const bytes=assembleSong(source.join('\n'),{version,base});
  const patch={};
  bytes.forEach((v,i)=>patch[base+i]=v);
  table.forEach((v,i)=>patch[bank+i]=v);
  const score=Cps1Score.fromBinary(bytes,{version,base,fmInstrumentTable:table});
  const audible=new Set(), slots=early?null:new OkiSlots425(), expected=[];
  while(!score.ended){
    const frame=score.stepTick();
    if(frame.fault) throw Error(frame.fault.message);
    for(const [,result] of dispatchTick(frame,audible,version,[],1,0,slots))
      for(const {register,value} of result.writes) expected.push([frame.tick,register,value]);
  }
  return {early,delayed,patch,expected};
}
console.log(JSON.stringify([fixture(true),fixture(false),fixture(true,true),fixture(false,true)]));
