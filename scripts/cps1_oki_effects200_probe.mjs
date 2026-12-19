// SPDX-License-Identifier: BSD-3-Clause
// Original effect records. The runner redirects command pointers in the temporary ROM image.
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {demoFm200} from '../docs/synth-cps1/sequencer/fm-audition.js';
import {OkiSlots200} from '../docs/synth-cps1/sequencer/oki-audition.js';

function trial(name,records,{length=200,stop=false}={}) {
  const slots=new OkiSlots200(), patch={}, sends={}, expected=[];
  for(const [i,[priority,loop=false,voice=1,attenuation=i]] of records.entries()){
    const addr=0x1e80+5*i, ptr=0x104d+2*i;
    patch[ptr]=addr>>8;
    patch[ptr+1]=addr&255;
    const record=[loop?129:128,i+1,attenuation,1<<(voice-1),priority];
    record.forEach((b,j)=>patch[addr+j]=b);
    sends[30+i]=37+i;
    expected.push(...slots.effect(voice,i+1,{priority,loop,attenuation}));
  }
  if(stop) {
    sends[30+records.length]=0xf2;
    expected.push(...slots.stop());
  }
  const repeat=slots.poll(slots.sent(),0).flatMap(group=>group.commands);
  return {name,patch,sends,expected,repeat,lengths:records.map(()=>length)};
}
function concurrent(voices,length,fm=false) {
  const test=trial('music-'+length+'-V'+voices.join(''),voices.map(v=>[4,true,v]),{length});
  const base=0x1f16, lines=[1,2,3,4].flatMap(v=>[
    'TRACK OKI'+v,'TEMPO 256','INSTR '+(4+v),'VOL 6','REST 1',
    ...Array(60).fill('NOTE 13, 1'),'END'
  ]);
  if(fm) {
    test.name='fm8-'+test.name;
    demoFm200.forEach((b,i)=>test.patch[0x10db+i]=b);
    for(let ch=1;ch<=8;ch++) {
      lines.push('TRACK FM'+ch,'TEMPO 256','INSTR 0','OCTAVE 3','GATE 192','REST 1',
        ...Array.from({length:60},(_,i)=>'NOTE '+(13+(i+ch)%5)+', 1'),'END');
    }
  }
  assembleSong(lines.join('\n'),{base,version:'2.00'}).forEach((b,i)=>test.patch[base+i]=b);
  test.lengths.push(...Array(8-voices.length).fill(512));
  test.sends={30:64};
  voices.forEach((v,i)=>test.sends[35+i]=37+i);
  return {...test,voices,fm};
}

const combinations=[[1,2],[1,3],[1,4],[2,3],[2,4],[3,4],[4,3,2,1]];
const timing = [11,12,200,512].flatMap(length =>
  [1,2,3,4].map(voice => ({...trial('loop-'+length+'-V'+voice,[[4,true,voice]],{length}),voice})));
console.log(JSON.stringify(process.argv.includes('--concurrent') ?
  [11,200].flatMap(n=>combinations.map(v=>concurrent(v,n,process.argv.includes('--fm8')))) :
  process.argv.includes('--timing') ? timing : [
  trial('priorities',[8,4,8,10,0,255].map(p=>[p]),{length:2048}),
  trial('attenuation',Array.from({length:8},()=>[8]),{length:2048}),
  trial('loop',[[4,true]]),
  trial('resume',[[4,true],[5]]),
  trial('deferred',[[5],[4,true]]),
  trial('saved-priority',[[5,true],[8],[3,true]]),
  trial('equal',[[5,true],[5]]),
  trial('zero',[[0,true]]),
  trial('stop-all',[1,2,3,4].map(v=>[5,true,v]),{length:2048,stop:true}),
  trial('stop-subset',[[5,true,1],[5,true,3]],{length:2048,stop:true})
]));
