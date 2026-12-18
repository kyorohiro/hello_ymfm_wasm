// SPDX-License-Identifier: BSD-3-Clause
// Original effect records. The runner redirects command pointers in the temporary ROM image.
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
const timing = [11,12,200,512].flatMap(length =>
  [1,2,3,4].map(voice => ({...trial('loop-'+length+'-V'+voice,[[4,true,voice]],{length}),voice})));
console.log(JSON.stringify(process.argv.includes('--timing') ? timing : [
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
