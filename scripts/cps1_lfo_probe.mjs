// SPDX-License-Identifier: BSD-3-Clause
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {dispatchTick} from '../docs/synth-cps1/sequencer/dispatch.js';
import {demoFm200,demoFm425} from '../docs/synth-cps1/sequencer/fm-audition.js';
import {OkiSlots425} from '../docs/synth-cps1/sequencer/oki-audition.js';

function fixture(early) {
  const version=early?'2.00':'4.25', base=early?0x1f16:0x23b6;
  const stride=early?32:40, bank=early?0x10db:0x1222;
  const flags=[0,1,2,4,8,16,32,64,128,160,192,224,130,162,194,226,255,127,3,0];
  const table=new Uint8Array(flags.length*stride);
  flags.forEach((flag,i)=>{
    const record=table.subarray(i*stride,(i+1)*stride);
    record.set((early?demoFm200:demoFm425).slice(0,stride));
    const rate=180+i, pm=20+i, am=60-i, sensitivity=(i%8)*16+i%4;
    if(early) record.set([flag,i%4,rate,pm,am,sensitivity],1);
    else record.set([flag,rate,pm,am,7,sensitivity],1);
    record[early?20:28]=128;
  });
  const source=[];
  for(let ch=0;ch<8;ch++){
    source.push('TRACK FM'+(ch+1),'TEMPO 256','GATE 0');
    for(let i=0;i<flags.length;i++){
      source.push('INSTR '+((i+ch)%flags.length),'TOGGLE_TIE','NOTE 13, 1',
        'TOGGLE_TIE','NOTE 14, 1','NOTE 15, 1');
    }
    source.push('END');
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
  return {early,patch,expected};
}
console.log(JSON.stringify([fixture(true),fixture(false)]));
