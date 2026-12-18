// SPDX-License-Identifier: BSD-3-Clause
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {fadeState425} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {demoFm425} from '../docs/synth-cps1/sequencer/fm-audition.js';

const patch={};
const record=demoFm425.slice(0,40);
record[5]=7;
for(let i=0;i<4;i++) record.set([2*i,0,((7-i)<<4)|i],8+3*i);
record.forEach((v,i)=>patch[0x1222+i]=v);
[128,1,0,0].forEach((v,i)=>patch[0x2226+i]=v);
const tracks=['FM1','OKI1'].flatMap(slot=>['TRACK '+slot,'TEMPO 256',
  slot==='FM1'?'INSTR 0':'INSTR 1',slot==='FM1'?'VOL 127':'VOL 8',
  'REST 1',...Array(105).fill('NOTE 13, 1'),'END']);
assembleSong(tracks.join('\n'),{version:'4.25',base:0x23b6}).forEach((v,i)=>patch[0x23b6+i]=v);
const cases=[];
for(const command of [0xf8,0xf9]) for(const speed of [0,1,64,128,255]){
  const states=Array.from({length:281},(_,u)=>fadeState425(command,speed,u));
  cases.push({command,speed,states});
}
console.log(JSON.stringify({patch,cases}));
