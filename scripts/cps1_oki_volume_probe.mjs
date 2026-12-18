// SPDX-License-Identifier: BSD-3-Clause
// Synthetic BGM for the private 4.25 sound program. No ROM bytes required here.
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {PlaybackClock} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {OkiSlots425} from '../docs/synth-cps1/sequencer/oki-audition.js';
import {dispatchTick} from '../docs/synth-cps1/sequencer/dispatch.js';

const base=0x23b6, version='4.25', phrases=[1,2,3,4];
const okiInstrumentTable=Uint8Array.from([0,...phrases].flatMap(i=>[128,i,0,0]));
function fixture(name,settings,held=false,table=okiInstrumentTable) {
  const tracks=[];
  for(const slot of ['FM4','OKI1','OKI2','OKI3','OKI4']) {
    const v=slot==='FM4'?0:Number(slot.slice(3));
    tracks.push('TRACK '+slot,'TEMPO 256');
    if(v) tracks.push('INSTR '+v);
    tracks.push('REST 1',v?'NOTE 13, 1':'REST 1');
    for(let i=0;i<32;i++) tracks.push(...settings(v,i),v?'NOTE 13, 1':'REST 1');
    tracks.push('END');
  }
  const bytes=assembleSong(tracks.join('\n'),{base,version});
  if(0x2222+table.length>base) throw Error('Instrument table overlaps score');
  const patch={};
  bytes.forEach((value,i)=>patch[base+i]=value);
  table.forEach((value,i)=>patch[0x2222+i]=value);
  const score=Cps1Score.fromBinary(bytes,{base,version,okiInstrumentTable:table});
  const clock=new PlaybackClock(), slots=new OkiSlots425(), expected=[];
  while(!score.ended) {
    const frame=clock.advance(score,{live:true});
    if(frame.fault) throw Error(frame.fault.message);
    // 18-byte phrases end before the next note. 2048-byte phrases
    // remain busy through all three suppressed notes in the held case.
    if(!held) slots.busy=0;
    for(const [,result] of dispatchTick(frame,new Set(),version,phrases,1,0,slots))
      for(const byte of result.commands) expected.push([frame.timeMs/16,byte]);
  }
  return {name:'bus-volume-'+name,patch,expected,early:false,end:99,observe:false,lengths:phrases.map(()=>held?2048:18)};
}

const batches=[];
for(const start of [0,128])
  batches.push(fixture('vol-'+start,(v,i)=>v?['VOL '+(start+(v-1)*32+i)]:[]));
for(let start=0;start<256;start+=32)
  batches.push(fixture('master-'+start,(v,i)=>v?['MASTER_VOL '+(start+i),'VOL '+[0,8,12,15,16][v]]:[]));
for(const writer of [0,2])
  batches.push(fixture('shared-'+writer,(v,i)=>v===writer?['MASTER_VOL '+(63-i)]:[]));
batches.push(fixture('busy',(v,i)=>v?['VOL '+[8,9,10,255,7,0,1,8][i%8]]:[],true));
for(const master of [0,3,31,63,64,66,67,127,128,255])
  batches.push(fixture('range-'+master,(v,i)=>v?['MASTER_VOL '+master,'VOL '+i]:[]));
for(const field of [2,3]) for(const start of [0,64,128,192]) {
  const table=Uint8Array.from(Array.from({length:64},(_,i)=>
    [128,1+(i>>5),field===2?start+i:0,field===3?start+i:0]).flat());
  batches.push(fixture('record-'+field+'-'+start,
    (v,i)=>v?['VOL 5','INSTR '+(((v-1)%2)*32+i)]:[],false,table));
}
console.log(JSON.stringify(batches));
