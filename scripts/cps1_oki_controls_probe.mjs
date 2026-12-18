// SPDX-License-Identifier: BSD-3-Clause
// In-memory scores only. Compare chip writes and the OKI flag byte per track.
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {PlaybackClock} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {dispatchTick} from '../docs/synth-cps1/sequencer/dispatch.js';
import {OkiSlots425} from '../docs/synth-cps1/sequencer/oki-audition.js';
import {demoFm200,demoFm425} from '../docs/synth-cps1/sequencer/fm-audition.js';

function fixture(early,mode) {
  const version=early?'2.00':'4.25', base=early?0x1f16:0x23b6;
  const phrases=[1,2,3,4], tracks=[], sweep=mode==='sweep';
  const fmInstrumentTable=early?demoFm200:demoFm425;
  const okiInstrumentTable=Uint8Array.from([0,...phrases].flatMap(i=>[128,i,0,0]));
  for(const v of phrases) {
    if(!sweep) tracks.push('TRACK FM'+v,'TEMPO 256','INSTR 0','OCTAVE 3','GATE 192',
      ...Array(21).fill('NOTE 13, 1'),'END');
    tracks.push('TRACK OKI'+v,'TEMPO 256','INSTR '+v,'VOL 6','REST 1');
    if(sweep) {
      for(let i=0;i<64;i++) {
        const n=64*(v-1)+i;
        tracks.push('PAN '+n,'GATE '+n,'BEND '+n,'TRANSPOSE '+n,'PORTAMENTO '+n,
          'OCTAVE '+(n%8),'NOTE '+(1+n%31)+', 1');
      }
    } else tracks.push('NOTE 13, 1','PAN '+(68+v),'PAN 128','NOTE 13, 1',
      'OCTAVE 6','NOTE 13, 1','TOGGLE_OCTAVE','NOTE 13, 1','GATE 152','NOTE 13, 1',
      'BEND 84','NOTE 13, 1','TRANSPOSE 85','NOTE 13, 1','PORTAMENTO 86','NOTE 13, 1',
      'GLOBAL_TRANSPOSE 2','NOTE 13, 1','TOGGLE_TIE','NOTE 13, 1','NOTE 14, 1',
      'TOGGLE_TIE','NOTE 15, 1','NOTE 13, 1','TOGGLE_TIE','NOTE 13, 1','REST 1',
      'TOGGLE_TIE','NOTE 13, 1','NOTE 13, 1','REST 1','NOTE 13, 1');
    tracks.push('REST 1','END');
  }
  const bytes=assembleSong(tracks.join('\n'),{version,base}), patch={};
  const put=(address,data)=>data.forEach((value,i)=>patch[address+i]=value);
  put(base,bytes);
  put(early?0x10db:0x1222,fmInstrumentTable);
  if(!early) put(0x2222,okiInstrumentTable);
  const score=Cps1Score.fromBinary(bytes,{base,version,fmInstrumentTable,okiInstrumentTable});
  const slots=early?null:new OkiSlots425(), clock=new PlaybackClock(early);
  const expected=[], flags=[], audible=new Set(), end=sweep?194:62;
  while(!score.ended){
    const frame=clock.advance(score,{live:true}), u=frame.timeMs/16;
    if(frame.fault) throw Error(frame.fault.message);
    if(u>end) break;
    if(slots && mode!=='busy') slots.busy=0;
    for(const [,result] of dispatchTick(frame,audible,version,phrases,1,0,slots)){
      for(const byte of result.commands) expected.push([u,0xf002,byte]);
      for(const {register,value} of result.writes) if(u) expected.push([u,register,value]);
    }
    const {tracks:state}=score.getState();
    flags.push(phrases.map(v=>{
      const t=state['OKI'+v];
      return early ? [t.noteFlags,t.gateFactor??0,t.okiOctave*12,t.transposeRaw??0,t.bendRaw??0,t.portamentoRate??0,t.okiPan]
        : [t.noteFlags];
    }));
  }
  return {early,mode,patch,end,expected,flags,lengths:phrases.map(()=>mode==='busy'?2048:18)};
}
console.log(JSON.stringify([true,false].flatMap(early=>['short','busy','sweep'].map(mode=>fixture(early,mode)))));
