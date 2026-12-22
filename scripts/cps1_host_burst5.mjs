// SPDX-License-Identifier: BSD-3-Clause
// Test oracle for port input, not an extra queue in the live player.
import {MusicFade5} from '../docs/synth-cps1/sequencer/fade5.js';
import {tempoAdjust5} from '../docs/synth-cps1/sequencer/timer5.js';
import {OkiPoll5} from '../docs/synth-cps1/sequencer/oki-audition.js';

const idle=[255,0];
const pulse=pairs=>pairs.flatMap(pair=>[pair,idle]);
export function cases(){
  const effects=[];
  const commands=[];
  for(let i=0;i<4;i++){
    for(const priority of [128,127,128,255]){
      const id=effects.length+1;
      effects.push([128,id,(16<<i)|2,priority]);
      commands.push([id,id]);
    }
  }
  const mixed=[];
  for(let offset=0;offset<8;offset++){
    const block=Array(40).fill(idle);
    const changes=[[250,13],[250,255],[250,0],[249,127],[248,255],[249,0],[248,1]];
    block.splice(offset,changes.length*2,...pulse(changes));
    mixed.push(...block);
  }
  mixed.push(...pulse(commands));
  return [
    {name:'mixed',stream:mixed,effects},
    {name:'held',stream:[[250,13],[250,255],[249,127],idle,[248,1],idle],effects:[]},
    ...[125,126,127,128,129,130].map(count=>({
      name:'burst'+count,stream:pulse(Array.from({length:count},(_,i)=>[250,i+1])),effects:[]
    }))
  ];
}

export function predict(early,{stream,effects},limit){
  const fade=new MusicFade5(), oki=new OkiPoll5();
  let previous=idle, offset=0;
  const rows=[], pending=[];
  for(let k=0;k<=limit;k++){
    const input=stream[k-1]??idle;
    const accept=early ? input[0]!==255 && previous[0]!==input[0]
                       : input[0]===255 && previous[0]!==255;
    if(accept){
      rows.push(['W',k]);
      pending.push(early?input:previous);
      if(pending.length===64)pending.length=0; // equal read/write indices
    }
    if(early || previous[0]===255 || input[0]===255)previous=input;
    if(k%4===2){
      if(pending.length){
        const [cmd,arg]=pending.shift();
        rows.push(['R',k,cmd,arg]);
        if(cmd===250)offset=tempoAdjust5(arg);
        else if(cmd>=248)fade.send(cmd,arg);
        else oki.requestEffect(effects[(early?cmd:arg)-1]);
      }
      fade.advance(1);
    }
    if(k%8===0){
      const {phase,active,command}=fade.state;
      const slots=Array.from({length:4},(_,i)=>[oki.priorities[i]??0,
        oki.effects[i]?128|oki.effects[i].phrase:0]);
      rows.push(['M',k,100+offset,phase,active?(command===248?1:255):0,...slots.flat()]);
    }
  }
  return rows;
}
