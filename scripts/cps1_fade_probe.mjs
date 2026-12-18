// SPDX-License-Identifier: BSD-3-Clause
import {MusicFade425} from '../docs/synth-cps1/sequencer/fade425.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {PlaybackClock} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {OkiSlots425} from '../docs/synth-cps1/sequencer/oki-audition.js';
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
if(process.argv[2]==='--changes'){
  const version='4.25',base=0x23b6;
  const bytes=assembleSong(tracks.join('\n'),{version,base});
  const changes=[];
  for(const [first,second,speed,frame] of [[248,249,128,78],[249,248,128,78],
      [249,249,128,78],[248,248,128,78],[249,248,255,160],[249,249,0,78],[248,249,0,78]]){
    const score=Cps1Score.fromBinary(bytes,{version,base,fmInstrumentTable:record});
    const clock=new PlaybackClock(), fade=new MusicFade425(), slots=new OkiSlots425();
    slots.effect(2,5,{loop:true,priority:3,attenuation:2});
    const snapshots=[],levels=[],initial=[];
    const start=25, change=frame===160?135:49;
    for(let u=0;u<=305;u++){
      const f=clock.advance(score,{live:true});
      if(f.timeMs!==16*u) throw Error('Fixture must advance one tick per update');
      fade.apply(f);
      if(u<start) continue;
      for(const row of f.instructions){
        if(row.slot==='FM1' && row.mnemonic==='NOTE') levels.push([u,96,row.fmPreview.writes[0].value]);
        if(row.slot==='OKI1' && row.mnemonic==='NOTE' && row.okiAttenuation!==null)
          for(let j=0;j<2;j++) levels.push([u,0xf002,129],[u,0xf002,16+row.okiAttenuation]);
      }
      if(u===start || u===change){
        const result=u===start ? fade.send(first,255,slots) : fade.send(second,speed,slots);
        for(const w of result.writes) initial.push([u,w.register,w.value]);
        for(const v of result.commands) initial.push([u,0xf002,v]);
      }
      const {active,phase,fm,oki}=fade.state;
      snapshots.push([Number(active),phase,fm,oki]);
    }
    changes.push({first,second,speed,frame,snapshots,levels,initial});
  }
  console.log(JSON.stringify({patch,changes}));
}else console.log(JSON.stringify({patch,cases}));
