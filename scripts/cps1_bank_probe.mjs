// SPDX-License-Identifier: BSD-3-Clause
// Only original instructions and logical PCs cross the MAME process boundary.
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {programWindow} from '../docs/synth-cps1/sequencer/image.js';

import {assembleTrack} from '../docs/synth-cps1/sequencer/assembler.js';
import {Cps1Track} from '../docs/synth-cps1/sequencer/track.js';

export function branchCases(){
  const cases=[];
  function add(name,entry,parts){
    const patch={};
    for(const [address,bytes] of parts)bytes.forEach((v,i)=>patch[address+i]=v);
    cases.push({name,entry,patch});
  }
  for(const pc of [0x8100,0xbffe,0xbfff])
    add('goto',pc,[[pc,[22,192,16]],[0x8001,[32]],[0xc010,[32,23]],[0x8011,[23]],[0xc020,[23]]]);
  for(const pc of [0x8100,0xbffc,0xbffd,0xbffe,0xbfff]){
    const mirror=[0x8001,pc===0xbfff ? [192,16,23] : [16,23]];
    const back=[22,pc>>8,pc&255];
    add('loop',pc,[[pc,[14,1,192,16,23]],[0xc010,[32,...back]],[0x8011,back],mirror]);
    if(pc<0xbffd)continue;
    const test=[[pc,[18,0,192,16,23]],[0xc010,[32,23]],[0x8011,[23]],mirror];
    add('break-skip',pc,test);
    add('break-take',0x8100,[...test,[0x8100,[14,1,pc>>8,pc&255,23]]]);
  }
  return cases;
}

export function predict(trial,version,slot){
  const {entry,patch}=trial;
  const base=0x7f00, options={version,base,headerAddress:base};
  const bytes=new Uint8Array(0xc030-base);
  bytes.set([entry>>8,entry&255],1+2*slot);
  for(const [addr,value] of Object.entries(patch))bytes[addr-base]=value;
  const score=Cps1Score.fromBinary(bytes,options);
  const reads=[];
  for(let n=0;n<32 && !score.ended;n++){
    const frame=score.stepTick();
    if(frame.fault)throw Error(frame.fault.message);
    for(const row of frame.instructions){
      const count=row.fetchCount??row.bytes.length;
      for(const [i,{bank,window}] of programWindow(version,row.pc,count).entries()){
        if(patch[window+bank*0x4000]!==row.bytes[i])throw Error('Read outside fixture');
        reads.push([bank,window,row.bytes[i]]);
      }
    }
  }
  if(!score.ended)throw Error('Unterminated bank probe');
  if(version==='4.25')reads.unshift(reads[0]); // entry check
  return reads;
}

export function loopTrials(){
  const trials=[], entry=0x8100;
  const all=fn=>[0,1,2,3].map(fn).join('\n');
  const sources={
    zero:all(i=>`LOOP ${i}, 0, next${i}
next${i}:
LOOP ${i}, 1, clear${i}
clear${i}:
LOOP ${i}, 1, clear${i}`),
    reuse:all(i=>`LOOP ${i}, 2, again${i}
again${i}:
LOOP ${i}, 6, again${i}`),
    smaller:all(i=>`LOOP ${i}, 4, a${i}
a${i}:
LOOP ${i}, 4, b${i}
b${i}:
LOOP ${i}, 1, c${i}
c${i}:`),
    nested:'inner:\n'+all(i=>`LOOP ${i}, 1, inner`),
    early:all(i=>`again${i}:
LOOP_BREAK ${i}, 0, done${i}
LOOP ${i}, 2, again${i}
done${i}:`),
    wrap:Array.from({length:255},(_,i)=>`LOOP 0, 255, n${i}\nn${i}:`).join('\n')+
      '\nLOOP 0, 0, after\nafter:\nLOOP 0, 0, done\ndone:',
    maximum:'again:\nLOOP 0, 255, again',
  };
  for(const version of ['2.00','4.25'])for(const slot of [0,8]){
    const options={version,base:entry,slot:slot?'OKI1':'FM1'};
    for(const [name,source] of Object.entries(sources)){
      if(name==='wrap' && version!=='2.00')continue;
      const bytes=assembleTrack(source+'\nEND',options);
      const patch=Object.fromEntries(Array.from(bytes,(v,i)=>[entry+i,v]));
      const track=new Cps1Track(bytes,options), expected=[], writes=[];
      while(!track.ended){
        if(expected.length>4096)throw Error('Nonterminating loop probe');
        const row=track.stepInstruction(), op=row.bytes[0];
        for(let i=0;i<(row.fetchCount??row.bytes.length);i++)expected.push([0,row.pc+i,row.bytes[i]]);
        if(row.mnemonic==='LOOP' || (row.mnemonic==='LOOP_BREAK' && row.fetchCount!==2)){
          const index=(op-14)%4;
          writes.push([index,track.getState().loops[index]?.counter??0]);
        }
      }
      if(version==='4.25')expected.unshift(expected[0]);
      trials.push({version,slot,name,entry,patch,expected,writes});
    }
  }
  return trials;
}

export function breakTrials(){
  const trials=[], entry=0x8100;
  for(const version of ['2.00','4.25'])for(const slot of [0,8]){
    for(const [initial,operand,take] of [[255,0,true],[0,255,true],[125,32,true],
      [32,72,true],[2,21,true],[104,151,false]]){
      const options={version,base:entry,slot:slot?'OKI1':'FM1'};
      const source=`TEMPO 256
OCTAVE 3
${take?'LOOP 0, 1, setup':''}
setup:
NOTE_STATE ${initial}
LOOP_BREAK 0, ${operand}, notes
notes:
NOTE 2, 2
NOTE 2, 2
END`;
      const bytes=assembleTrack(source,options);
      const patch=Object.fromEntries(Array.from(bytes,(v,i)=>[entry+i,v]));
      const track=new Cps1Track(bytes,options), expected=[], snapshots=[];
      while(!track.ended){
        const row=track.stepInstruction();
        for(let i=0;i<(row.fetchCount??row.bytes.length);i++)expected.push([0,row.pc+i,row.bytes[i]]);
        const {noteFlags,wait,fmOctave}=track.getState();
        if(row.mnemonic==='LOOP_BREAK'||row.mnemonic==='NOTE')
          snapshots.push([noteFlags,wait,slot?null:fmOctave*12]);
        while(track.advanceTick()){}
      }
      if(version==='4.25')expected.unshift(expected[0]);
      trials.push({version,slot,name:`flags-${initial}-${operand}`,entry,patch,expected,snapshots});
    }
  }
  return trials;
}
