// SPDX-License-Identifier: BSD-3-Clause
import {slotOrder} from '../docs/synth-cps1/sequencer/song-header.js';
import {PlaybackClock} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {fmBasePitch,fmTargetPitch} from '../docs/synth-cps1/sequencer/fm-note.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {dispatch,eventsForTick} from '../docs/synth-cps1/sequencer/dispatch.js';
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
const conflicts=process.argv[2]==='--tempo-conflicts';
const glideTempo=process.argv[2]==='--glide-tempo';
const tieLevels=process.argv[2]==='--tie-levels';
const pitchLevels=tieLevels || process.argv[2]==='--pitch-levels';
const rangeProbe=pitchLevels || process.argv[2]==='--pitch-range';
const glideFloor=process.argv[2]==='--glide-floor';
const stagger=process.argv[2]==='--loop-end';
const loopTempo=stagger || process.argv[2]==='--loop-tempo';
const changes=loopTempo || glideTempo || conflicts || process.argv[2]==='--tempo';
const initial=process.argv[2]==='--initial-gates';
const breakKeys=process.argv[2]==='--break-keys';
const intervals=process.argv[2]==='--retarget-intervals';
const fractional=process.argv[2]==='--fractional-glide';
const retarget=fractional || intervals || process.argv[2]==='--retarget-glide';
const tieGlide=retarget || process.argv[2]==='--tie-glide';
const gateMode=rangeProbe || glideFloor || tieGlide || breakKeys || initial || changes || process.argv[2]==='--gates';
const transitions={};
if(!loopTempo)for(const [from,to] of [[64,256],[256,64],[192,320],[320,192],[128,512],[512,128],[320,320]]){
  for(const conductor of [8,1]){
    const parts=[63,64,85,128,170,192,255].map(g=>['GATE '+g,'NOTE 13, 3','NOTE 15, 2','REST 1']);
    parts.splice(conductor-1,0,['REST 1','TEMPO '+to,'REST 2','TEMPO '+from,'REST 3']);
    transitions['gates'+from+'-'+to+'-FM'+conductor]=parts;
  }
}
// Change tempo during the first note of each pass. All tracks take
// the break on pass two. Optionally extend just the conductor by six ticks.
if(loopTempo)for(const [from,to] of [[256,160],[160,256],[224,320],[320,224],[128,512],[512,128]])
  for(const conductor of [1,8])for(const tie of [false,true]){
    const parts=[0,1,64,128,192,254,255,0].map((gate,i)=>{
      const slot=i%4;
      const lead=i+1===conductor?['REST 1','TEMPO '+to,'REST 2','TEMPO '+from,'REST 1']:['NOTE 13, 3'];
      return ['GATE '+gate,'again:',...lead,'LOOP_BREAK '+slot+', 0, finish',
        'NOTE 15, 2','LOOP '+slot+', 1, again','finish:',
        ...(tie?['TOGGLE_TIE']:[]),'NOTE 17, '+(stagger && i+1===conductor?3:2)];
    });
    transitions['gates'+from+'-'+to+'-loop-FM'+conductor+(tie?'-tie':'')]=parts;
  }
const simultaneous={};
for(const slots of [[8,9],[9,12],[1,4,8],[1,8],[3,4],Array.from({length:12},(_,i)=>i+1)]){
  for(const reverse of [false,true]){
    const values=slots.length===2 ? [64,320] : slots.length===3 ? [128,256,384] :
      slots.map(n=>64+n*16);
    if(reverse) values.reverse();
    const parts=[64,85,128,170,192,255,86,63].map(g=>['GATE '+g,'NOTE 13, 3','NOTE 15, 2','REST 1']);
    slots.forEach((slot,index)=>{
      parts[slot-1]=['REST 1','TEMPO '+values[index],'REST 2','TEMPO '+values.at(-1-index),'REST 3'];
    });
    simultaneous['gates320-'+slots.map(n=>slotOrder[n-1]).join('+')+'-'+values.join('-')]=parts;
  }
}
const fixed=Object.fromEntries([64,128,192,256,320,384,512].map(n=>['gates'+n,gates]));
const pitch={held,ties,slides,long,falls,plain:slides.map(part=>part.filter(cmd=>cmd!=="TOGGLE_TIE"))};
const initialGates={};
for(const tempo of [256,128,384]){
  for(const factor of [null,0,255]){
    const parts=Array.from({length:8},()=>[
      ...(factor===null?[]:['GATE '+factor]),
      'NOTE 13, 1','NOTE 14, 2','NOTE 15, 3','NOTE 16, 4','REST 1'
    ]);
    initialGates['gates'+tempo+'-'+(factor??'default')]=parts;
  }
}
// FM1–8 vary prior tie, new tie and forced pending tie independently.
const branches={};
if(breakKeys)for(const take of [true,false])for(const tempo of [256,192,320]){
  const parts=Array.from({length:8},(_,i)=>{
    const slot=i%4;
    const flags=(i&2?64:0)|(i&4?128:0);
    return [...(i&1?['TOGGLE_TIE']:[]),'NOTE 13, 2',
      ...(take?['LOOP '+slot+', 1, setup']:[]),'setup:',
      'LOOP_BREAK '+slot+', '+flags+', next','next:',
      'NOTE 14, 2','NOTE_STATE 0','NOTE 15, 2','NOTE 16, 2','REST 2'];
  });
  branches['gates'+tempo+(take?'-break':'-skip')]=parts;
}
// Vary tie into the glide, tie out of it and direction independently.
const glides={};
if(fractional){
  // Same two-semitone move both ways. All four rates cross the
  // destination between driver updates, including the return to 13.
  for(const tempo of [160,224,256,320])for(const duration of [2,3,4]){
    glides['gates'+tempo+'-fractional-d'+duration]=Array.from({length:8},(_,i)=>[
      'TOGGLE_TIE','NOTE 13, 2','PORTAMENTO '+[12,24,48,96][i%4],
      'NOTE '+(i<4?15:11)+', '+duration,'TOGGLE_TIE','NOTE 13, 5','REST 2'
    ]);
  }
}else if(retarget)for(const duration of intervals?[2,3]:[1])for(const tempo of [160,224,256,320])for(const rate of [16,32])for(const next of [0,rate,64]){
  glides['gates'+tempo+'-retarget-'+rate+'-'+next+(intervals?'-d'+duration:'')]=Array.from({length:8},(_,i)=>{
    const sign=i<4?1:-1;
    // Change direction, continue, return to origin, or keep the same target.
    const target=13+sign*[-4,8,0,6][i%4];
    return ['TOGGLE_TIE','NOTE 13, 2','PORTAMENTO '+rate,'NOTE '+(13+sign*6)+', '+duration,
      ...(next===rate?[]:['PORTAMENTO '+next]),'TOGGLE_TIE','NOTE '+target+', 4','REST 2'];
  });
}
else if(tieGlide)for(const bend of [false,true])for(const tempo of [256,192,320])for(const rate of [32,127]){
  glides['gates'+tempo+'-glide'+rate+(bend?'-bend':'')]=Array.from({length:8},(_,i)=>[
    'PORTAMENTO '+rate,...(i&1?['TOGGLE_TIE']:[]),'NOTE 13, 2',
    'NOTE_STATE '+(i&2?64:0),...(bend?['BEND 127']:[]),'NOTE '+(i&4?10:16)+', 3',
    'NOTE_STATE 0',...(bend?['BEND 128']:[]),'NOTE 13, 2','REST 2']);
}
const edges={};
if(glideTempo)for(const [from,to] of [[192,320],[320,192],[128,512],[512,128]])for(const conductor of [1,8]){
  const parts=[1,16,32,64,127,128,255].map((rate,i)=>[
    'PORTAMENTO '+rate,...(i&1?['TOGGLE_TIE']:[]),'NOTE 13, 2',
    'NOTE_STATE 0','NOTE '+(i&2?7:19)+', 3','REST 2']);
  parts.splice(conductor-1,0,['REST 2','REST 1','TEMPO '+to,'REST 2','TEMPO '+from,'REST 1','REST 2']);
  edges['gates'+from+'-glide-to'+to+'-FM'+conductor]=parts;
}
if(glideFloor)for(const octave of [0,1]){
  edges['gates256-floor'+octave]=[128,127,129,255,64,32,16,1].map(rate=>[
    'OCTAVE '+octave,'PORTAMENTO '+rate,'NOTE 5, 2','NOTE 2, 4']);
}
// Probe fractional values around the two lower KC boundaries.
if(glideFloor)for(const target of [3,4]){
  edges['gates256-floor-bend'+target]=[0,1,127,128,129,254,255,64].map(bend=>[
    'OCTAVE 0','PORTAMENTO 128','NOTE 5, 2','BEND '+bend,'NOTE '+target+', 4']);
}
if(rangeProbe && !tieLevels){
  const offsets=[-3,-2,-1,0,1,2,3,4];
  for(const base of [0,96]){
    edges['gates256-direct'+base]=offsets.map(n=>[
      'OCTAVE '+base/12,'TRANSPOSE '+(n&255),
      ...[0,127,128,255].flatMap(b=>['BEND '+b,'NOTE 2, 2'])]);
  }
  for(const [index,values] of [[-128,-127,-99,-13,-12,-5,-4,-3],[96,97,107,108,109,120,126,127]].entries()){
    edges['gates256-wide'+index]=values.map(n=>[
      'OCTAVE 0','TRANSPOSE '+(n&255),'NOTE 2, 2','BEND 255','NOTE 2, 2']);
  }
  for(const global of [127,128]){
    edges['gates256-global'+global]=[-128,-127,-32,-31,0,1,126,127].map(n=>[
      'GLOBAL_TRANSPOSE '+global,'OCTAVE 0','TRANSPOSE '+(n&255),'NOTE 2, 2','BEND 128','NOTE 2, 2']);
  }
  edges['gates256-natural']=[1,2,3,4,5,6,7,8].map(n=>[
    'OCTAVE 0','NOTE '+n+', 2','BEND 128','NOTE '+n+', 2']);
  for(const rate of [64,128,255]){
    edges['gates256-up'+rate]=offsets.map(n=>[
      'OCTAVE 7','NOTE 10, 2','PORTAMENTO '+rate,'TRANSPOSE '+(n+4),'NOTE 10, 3']);
  }
}
if(tieLevels){
  for(const mode of ['volume','instrument','before','after','slide','repeat','rest']){
    edges['gates256-tie-'+mode]=Array.from({length:8},(_,ch)=>{
      const change=['INSTR '+(mode==='repeat'?ch:7-ch)];
      const volume=['VOL '+[0,16,32,48,64,80,112,127][ch]];
      return [
        'TOGGLE_TIE','NOTE 13, 2',
        ...(mode==='slide'?['PORTAMENTO 32']:[]),
        ...(mode==='before'?volume:[]),
        ...(mode==='volume'?[]:change),
        ...(['after','slide','volume','rest'].includes(mode)?volume:[]),
        ...(mode==='rest'?['REST 1']:[]),
        'NOTE 13, 2','NOTE 18, 2','TOGGLE_TIE','NOTE 10, 2','REST 1','NOTE 10, 2',
      ];
    });
  }
}else if(pitchLevels){
  edges['gates256-all-scales']=Array.from({length:8},()=>[
    'OCTAVE 8','NOTE 2, 2','BEND 255','NOTE 2, 2','BEND 0','OCTAVE 3','NOTE 10, 2']);
  edges['gates256-scale']=[9,10,11,12,40,86,87,88].map(k=>[
    'OCTAVE 0','TRANSPOSE '+(k-1),'NOTE 2, 2','BEND 127','NOTE 2, 2','BEND 128','NOTE 2, 2']);
  edges['gates256-scale-slide']=[0,1,2,3,4,5,6,7].map(n=>[
    'OCTAVE 0','NOTE 2, 2','PORTAMENTO 32','TRANSPOSE '+(93+n),'NOTE 2, 3','TRANSPOSE 0','NOTE 2, 3']);
}

// One algorithm per channel, with distinguishable levels and key scaling per slot.
function levelBank(early,allScales){
  const size=early?32:40, bank=new Uint8Array(8*size);
  for(let ch=0;ch<8;ch++){
    const record=(early?demoFm200:demoFm425).slice(0,size);
    if(early){
      record[7]=56+ch;
      record.set([11,22,33,44],12);
    }else{
      record[5]=8|ch;
      for(let i=0;i<4;i++){
        const scale=allScales?(ch*4+i)%16:[1,5,10,15][i];
        record.set([3*i,scale,0],8+3*i);
      }
    }
    if(tieLevels){
      record[early?0:7]=ch%2?0x78:0x48;
      record[early?8:20]=ch+1;
    }
    bank.set(record,ch*size);
  }
  return bank;
}
const fixtures=rangeProbe || glideTempo || glideFloor ? edges : tieGlide ? glides : breakKeys ? branches : initial ? initialGates : conflicts ? simultaneous : changes ? transitions : gateMode ? fixed : pitch;
const batches=[];
for(const early of [true,false]){
  const version=early?'2.00':'4.25', base=early?0x1f16:0x23b6;
  for(const [name,parts] of Object.entries(fixtures)){
    const fmInstrumentTable=pitchLevels?levelBank(early,name==='gates256-all-scales'):(early?demoFm200:demoFm425);
    const tempo=gateMode?parseInt(name.slice(5),10):256;
    const patch={};
    // Distinguish all initial writes while keeping the last operand at 320.
    const last=early?11:7;
    const tracks=parts.flatMap((part,i)=>['TRACK '+slotOrder[i],
      'TEMPO '+(conflicts && parts.length===12 && i!==last ? 257+i : tempo),
      ...(i<8?[...(pitchLevels?['INSTR '+i,'VOL 96']:['INSTR 0']),'OCTAVE 3',...(initial?[]:['GATE 192'])]:[]),...part,'END']);
    const bytes=assembleSong(tracks.join('\n'),{base,version});
    bytes.forEach((v,i)=>patch[base+i]=v);
    fmInstrumentTable.forEach((v,i)=>patch[(early?0x10db:0x1222)+i]=v);
    const score=Cps1Score.fromBinary(bytes,{version,base,fmInstrumentTable});
    const clock=new PlaybackClock(), audible=new Set();
    const expected=parts.slice(0,8).map(()=>[]);
    const targets=rangeProbe ? parts.map(()=>[]) : undefined;
    const pitchKeys=(loopTempo || rangeProbe || breakKeys || tieGlide || glideTempo || glideFloor) ? parts.map(()=>[]) : undefined;
    const tempoWrites=changes ? [] : undefined;
    const endUpdates=loopTempo?[]:undefined, bus=loopTempo?[]:undefined;
    let updates;
    while(!score.ended){
      const frame=clock.advance(score,{live:true});
      updates=frame.timeMs/16;
      if(frame.fault)throw Error(frame.fault.message);
      for(const event of eventsForTick(frame)){
        if(loopTempo){
          if(event.mnemonic==='END')endUpdates[Number(event.slot.slice(2))-1]=updates;
          for(const {register,value} of dispatch(event,audible,version,[]).writes)
            bus.push([updates,register,value]);
        }
        if(targets && event.mnemonic==='NOTE'){
          const state=score.getState().tracks[event.slot];
          const pitch=fmBasePitch(state,score.globalTranspose,version);
          const bend=(state.bendRaw<<24)>>24;
          targets[Number(event.slot.slice(2))-1].push((Math.floor(fmTargetPitch(pitch,bend,version)/256)+2)&255);
        }
        if(changes && event.mnemonic==='TEMPO') tempoWrites.push([updates,event.bytes[1]*256+event.bytes[2]]);
        const writes=pitchLevels && event.mnemonic!=='END' ? dispatch(event,audible,version,[]).writes : event.fmPreview?.writes??[];
        for(const {register:r,value:v} of writes){
          if(gateMode){
            if(pitchKeys && (tieLevels || r===8 || (r>=40 && r<56) || (pitchLevels && r>=96 && r<128)))
              pitchKeys[Number(event.slot.slice(2))-1].push([updates,r,v]);
            if(r===8)expected[Number(event.slot.slice(2))-1].push([frame.timeMs/16,v]);
          }else if((r>=40&&r<56)||(r===8&&(v&120)))expected[Number(event.slot.slice(2))-1].push([r,v]);
        }
      }
    }
    const gateStores=initial ? (name.endsWith('-default') ? [0] : [0,Number(name.split('-')[1])]) : undefined;
    batches.push({patch,name,early,expected,updates,endUpdates,bus,tempo,tempoWrites,gateStores,pitchKeys,targets,pitchLevels:pitchLevels||undefined,tieLevels:tieLevels||undefined});
  }
}
console.log(JSON.stringify(batches));
