// SPDX-License-Identifier: BSD-3-Clause
import {PlaybackClock} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {eventsForTick} from '../docs/synth-cps1/sequencer/dispatch.js';
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {demoFm200,demoFm425} from '../docs/synth-cps1/sequencer/fm-audition.js';

const bends=[0,1,3,4,124,128,252,255];
const cases=bends.map(v=>['BEND '+v,'NOTE 13, 1','BEND 64','REST 1','BEND 0','REST 1']);
const slides=[0,1,4,16,64,127,128,255].map(v=>['PORTAMENTO '+v,'TOGGLE_TIE','NOTE 13, 1','NOTE 15, 1','TOGGLE_TIE','NOTE 13, 1','NOTE 16, 1']);
const held=cases.map(part=>['GATE 0',...part]);
const long=slides.map(part=>part.map(cmd=>cmd.replace(', 1',', 3')));
const ties=bends.map(v=>['TOGGLE_TIE','NOTE 13, 1','BEND '+v,'NOTE 13, 1','TOGGLE_TIE','NOTE 15, 1','NOTE 16, 1']);
const falls=bends.map((_,i)=>['PORTAMENTO 128','TOGGLE_TIE','NOTE '+(14+i)+', 1','TOGGLE_TIE','NOTE '+(12+i)+', 3']);
const gates=[0,1,85,86,128,170,171,255].map(g=>['GATE '+g,'NOTE 13, 1','NOTE 14, 2','TOGGLE_TIE','NOTE 15, 1','TOGGLE_TIE','NOTE 16, 3','REST 1']);
const changes=process.argv[2]==='--tempo';
const gateMode=changes || process.argv[2]==='--gates';
const transitions={};
for(const [from,to] of [[64,256],[256,64],[192,320],[320,192],[128,512],[512,128],[320,320]]){
  for(const conductor of [8,1]){
    const parts=[63,64,85,128,170,192,255].map(g=>['GATE '+g,'NOTE 13, 3','NOTE 15, 2','REST 1']);
    parts.splice(conductor-1,0,['REST 1','TEMPO '+to,'REST 2','TEMPO '+from,'REST 3']);
    transitions['gates'+from+'-'+to+'-FM'+conductor]=parts;
  }
}
const batches=[];
for(const early of [true,false]){
  const version=early?'2.00':'4.25', base=early?0x1f16:0x23b6;
  for(const [name,parts] of Object.entries(changes?transitions:gateMode?{gates320:gates,gates64:gates,gates128:gates,gates192:gates,gates256:gates,gates384:gates,gates512:gates}:{held,ties,slides,long,falls,plain:slides.map(part=>part.filter(cmd=>cmd!=="TOGGLE_TIE"))})){
    const tempo=gateMode?parseInt(name.slice(5),10):256;
    const patch={};
    const tracks=parts.flatMap((part,i)=>['TRACK FM'+(i+1),'TEMPO '+tempo,'INSTR 0','OCTAVE 3','GATE 192',...part,'END']);
    const bytes=assembleSong(tracks.join('\n'),{base,version});
    bytes.forEach((v,i)=>patch[base+i]=v);
    (early?demoFm200:demoFm425).forEach((v,i)=>patch[(early?0x10db:0x1222)+i]=v);
    const score=Cps1Score.fromBinary(bytes,{version,base,fmInstrumentTable:early?demoFm200:demoFm425});
    const clock=new PlaybackClock();
    const expected=parts.map(()=>[]);
    const tempoWrites=changes ? [] : undefined;
    let updates;
    while(!score.ended){
      const frame=clock.advance(score,{live:true});
      updates=frame.timeMs/16;
      if(frame.fault)throw Error(frame.fault.message);
      for(const event of eventsForTick(frame)){
        if(changes && event.mnemonic==='TEMPO') tempoWrites.push(event.bytes[1]*256+event.bytes[2]);
        for(const {register:r,value:v} of event.fmPreview?.writes??[]){
          if(gateMode){
            if(r===8)expected[Number(event.slot.slice(2))-1].push([frame.timeMs/16,v]);
          }else if((r>=40&&r<56)||(r===8&&(v&120)))expected[Number(event.slot.slice(2))-1].push([r,v]);
        }
      }
    }
    batches.push({patch,name,early,expected,updates,tempo,tempoWrites});
  }
}
console.log(JSON.stringify(batches));
