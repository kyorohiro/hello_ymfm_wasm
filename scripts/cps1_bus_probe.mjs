// SPDX-License-Identifier: BSD-3-Clause
// Original simultaneous attacks. Only the probe projects the observed OKI
// retrigger protocol. The interactive audition still owns its voice selection.
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {PlaybackClock} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {eventsForTick} from '../docs/synth-cps1/sequencer/dispatch.js';
import {demoFm200,demoFm425} from '../docs/synth-cps1/sequencer/fm-audition.js';
import {okiStartBytes,okiStopByte,okiStop425} from '../docs/synth-cps1/sequencer/oki-audition.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {slotOrder} from '../docs/synth-cps1/sequencer/song-header.js';

function fixture(early,tempo,channels) {
  const version=early?'2.00':'4.25', base=early?0x1f16:0x23b6;
  const fmInstrumentTable=early?demoFm200:demoFm425;
  const okiInstrumentTable=Uint8Array.from([0,1,2,3,4].flatMap(i=>[128,i,0,0]));
  const tracks=slotOrder.flatMap((slot,i)=>{
    if(i<8 && !channels.includes(i+1)) return [];
    const setup=i<8?['INSTR 0','OCTAVE 3','GATE 192']:['INSTR '+(i-7)];
    return ['TRACK '+slot,'TEMPO '+tempo,...setup,'REST 1','NOTE 13, 1','NOTE 14, 1','NOTE 15, 1','REST 1','END'];
  });
  const bytes=assembleSong(tracks.join('\n'),{version,base});
  const patch={};
  function put(address,data){data.forEach((v,i)=>patch[address+i]=v);}
  put(base,bytes);
  if(!early && process.argv[2]==='--oki-song'){
    // Command 2: rotate OKI phrases to distinguish a new song from a restart.
    const rotated=tracks.map(line=>line.replace(/^INSTR ([1-4])$/,(_,n)=>'INSTR '+(n%4+1)));
    put(0x2fd9,assembleSong(rotated.join('\n'),{version,base:0x2fd9}));
  }
  put(early?0x10db:0x1222,fmInstrumentTable);
  if(!early) put(0x2222,okiInstrumentTable);
  const score=Cps1Score.fromBinary(bytes,{base,version,fmInstrumentTable,okiInstrumentTable});
  const clock=new PlaybackClock(), expected=[], started=new Set();
  let end;
  while(!score.ended){
    const frame=clock.advance(score,{live:true});
    if(frame.fault) throw Error(frame.fault.message);
    const update=frame.timeMs/16;
    if(frame.tick===12 && !frame.subtick) end=update;
    const repeat=new Map();
    for(const event of eventsForTick(frame)){
      const {slot,okiPreview,fmPreview}=event;
      if(okiPreview){
        const voice=Number(slot.slice(3));
        if(early || started.has(slot)) expected.push([update,0xf002,okiStopByte(voice)]);
        started.add(slot);
        const pair=okiStartBytes(okiPreview.phrase,voice,0);
        for(const value of pair) expected.push([update+Number(early),0xf002,value]);
        if(!early) repeat.set(voice,pair);
      }
      for(const {register,value} of fmPreview?.writes ?? []) expected.push([update,register,value]);
    }
    // 4.25 sends the second pair between the two FM slots in each group,
    // even when the first FM slot has no score. Insert it before the next group.
    for(const [voice,pair] of repeat){
      const at=expected.findIndex(([u,r,v])=>u===update && r===0xf002 && v===pair[0]);
      let pos=at+2;
      while(pos<expected.length){
        const [,r,v]=expected[pos];
        if(r===0xf002 || ((r===8?v:r)&7)!==2*(voice-1)) break;
        pos++;
      }
      expected.splice(pos,0,...pair.map(value=>[update,0xf002,value]));
    }
  }
  if(early) expected.sort((a,b)=>a[0]-b[0] || Number(a[1]===0xf002)-Number(b[1]===0xf002));
  return {name:'bus-'+tempo+'-'+channels.join(''),early,patch,end,expected};
}

const batches=[];
for(const early of [true,false]) for(const tempo of [256,128,320]){
  for(const channels of [[1,2,3,4,5,6,7,8],[4]]) batches.push(fixture(early,tempo,channels));
}
const result = process.argv[2]==='--oki-stop-table'
  ? Object.fromEntries([0xf2,0xf7].map(cmd=>[cmd,Array.from({length:16},(_,mask)=>okiStop425(cmd,mask))]))
  : batches;
console.log(JSON.stringify(result));
