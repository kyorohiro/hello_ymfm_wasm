// SPDX-License-Identifier: BSD-3-Clause
import {PlaybackClock} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {resetTiming} from '../docs/synth-cps1/timed-audio.js';
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {densePollTicks425,dispatchTick} from '../docs/synth-cps1/sequencer/dispatch.js';
import {demoFm200,demoFm425,demoLfoBank} from '../docs/synth-cps1/sequencer/fm-audition.js';
import {OkiSlots425,replaySlots} from '../docs/synth-cps1/sequencer/oki-audition.js';

function fixture(early) {
  const stride=early?32:40;
  const flags=[0,1,2,4,8,16,32,64,128,160,192,224,130,162,194,226,255,127,3,0];
  const table=new Uint8Array(flags.length*stride);
  flags.forEach((flag,i)=>{
    const record=table.subarray(i*stride,(i+1)*stride);
    record.set((early?demoFm200:demoFm425).slice(0,stride));
    const rate=180+i, pm=20+i, am=60-i, sensitivity=(i%8)*16+i%4;
    if(early) record.set([flag,i%4,rate,pm,am,sensitivity],1);
    else record.set([flag,rate,pm,am,7,sensitivity],1);
    record[early?20:28]=128;
  });
  const source=[];
  for(let ch=0;ch<8;ch++){
    source.push('TRACK FM'+(ch+1),'TEMPO 256','GATE 0');
    for(let i=0;i<flags.length;i++){
      source.push('INSTR '+((i+ch)%flags.length),'TOGGLE_TIE','NOTE 13, 1',
        'TOGGLE_TIE','NOTE 14, 1','NOTE 15, 1');
    }
    source.push('END');
  }
  return trace(early,source,table);
}

// FM1 holds a single note. FM2 changes the shared depths without a new
// attack. In the competing case FM3 writes zero depths on the same tick.
function tied(early,mode,competing){
  const version=early?'2.00':'4.25', stride=early?32:40;
  const table=new Uint8Array(3*stride);
  const active=demoLfoBank(version,mode).slice(0,stride);
  const silent=active.slice();
  silent.fill(0,early?4:3,early?6:5);
  if(!early) active[1]|=2; // reset on the next fresh attack
  table.set(silent);
  table.set(active,stride);
  table.set((early?demoFm200:demoFm425).slice(0,stride),2*stride);
  const source=['TRACK FM1','TEMPO 256','GATE 255','INSTR 0','OCTAVE 4','NOTE 10, 5','END',
    'TRACK FM2','TEMPO 256','GATE 192','INSTR 2','TOGGLE_TIE','NOTE 13, 3',
    'INSTR 1','NOTE 13, 3','INSTR 2','NOTE 14, 3',
    'INSTR 1','TOGGLE_TIE','NOTE 15, 2','NOTE 16, 2','END'];
  if(competing) source.push('TRACK FM3','TEMPO 256','GATE 192','INSTR 2','TOGGLE_TIE',
    'NOTE 10, 3','INSTR 0','TOGGLE_TIE','NOTE 11, 3','REST 4','END');
  return {...trace(early,source,table),mode,competing,channels:competing?3:2};
}

// Only bit 1 differs between each pair. FM2 never loads the shared depths.
function phase(mode,reset,delay,writers=[2],oki=[],busyMask,pollTicks,boundaryAttack=0,rhythm,tempoChange,changeTick=42,tempoVoice=1,restoreVoice=tempoVoice,fmTempo,fmWriter,secondWriter,slide,controls=[]){
  const table=demoLfoBank('4.25',mode);
  table.set(demoFm425.slice(0,40),40);
  if(reset) table[41]=2;
  const source=['TRACK FM1','TEMPO 256','GATE 255','INSTR 0','OCTAVE 4','NOTE 10, 5','END'];
  if(secondWriter==='tie')source.splice(-2,0,'TOGGLE_TIE');
  if(fmTempo && !fmWriter)source.splice(-1,0,'TEMPO '+fmTempo);
  if(fmWriter===1)source.splice(-1,0,'TEMPO '+fmTempo,
    ...(slide?.rate?['PORTAMENTO '+slide.rate]:[]),'NOTE '+(slide?.target??10)+', 5');
  if(slide?.redirect)source.splice(-2,1,'NOTE '+slide.target+', '+(slide.duration??1),'TOGGLE_TIE','NOTE 10, 5');
  else if(secondWriter==='tie')source.splice(-2,0,'TOGGLE_TIE');
  for(const ch of writers){
    source.push('TRACK FM'+ch,'TEMPO 256','GATE 192','INSTR 1','REST '+delay,'NOTE 13, 3');
    if(ch===2)source.push(...controls);
    if(fmWriter===ch)source.push('TEMPO '+fmTempo);
    if(secondWriter===ch)source.push('TEMPO '+tempoChange);
    if(Array.isArray(secondWriter) && secondWriter.includes(ch))
      source.push('TEMPO '+(ch===secondWriter.at(-1) && !tempoVoice.includes(tempoChange)?tempoChange:180+ch));
    source.push('END');
  }
  for(const voice of oki){
    source.push('TRACK OKI'+voice,'TEMPO 256','INSTR '+voice,
      busyMask===undefined?'REST '+delay:'NOTE 13, '+delay,'NOTE 13, 3');
    let tick=3*2**(delay-1)+12;
    for(const d of rhythm?.[voice-1] ?? (boundaryAttack?[3]:[])){
      if(tempoChange && (tick===changeTick || tick===changeTick+24)){
        const writer=tick===changeTick?tempoVoice:restoreVoice;
        const value=Array.isArray(writer)?writer[voice-1]:voice===writer?(tick===changeTick?tempoChange:256):0;
        if(value)source.push('TEMPO '+value);
      }
      source.push('NOTE 13, '+d);
      tick+=3*2**(d-1);
    }
    source.push('END');
  }
  const lengths=pollTicks?pollTicks.map((ticks,i)=>Math.floor(ticks/2)+((busyMask>>i)&1)):
    busyMask===undefined?undefined:[1,2,4,8].map(bit=>busyMask&bit?2048:18);
  const trial=trace(false,source,table,oki.length>0,lengths,!!pollTicks && !boundaryAttack && !rhythm);
  if(pollTicks){
    const live=trace(false,source,table,true,lengths,!boundaryAttack && !rhythm,true);
    // Without worklet reports, compare only through the predicted attack.
    const until=boundaryAttack ? 3*2**(delay-1)+(boundaryAttack===2?12:0) : Infinity;
    const window=run=>JSON.stringify(run.expected.filter(([t])=>t<=until));
    if(window(live)!==window(trial) || JSON.stringify(live.starts)!==JSON.stringify(trial.starts))throw Error('Live and replay commands differ');
  }
  const attack=trial.expected.find(([,r])=>r===1)?.[0];
  const commands=trial.expected.filter(([t,r])=>t===attack && r===0xf002).map(([, ,byte])=>byte);
  const timing=resetTiming(writers.map(ch=>ch-1),commands,attack*16,trial.tiedLead);
  return {...trial,mode,reset,delay,writers,oki,busyMask,lengths,offsets:timing.map(x=>x.offset),widths:timing.map(x=>x.width)};
}

// Match the private probe's synthetic phrase addresses and inclusive ends.
function phraseSlots(lengths,live){
  const rom=new Uint8Array(0x40000);
  lengths.forEach((length,i)=>{
    const start=(i+1)*4096,end=start+length-1;
    rom.set([0,start>>8,0,0,end>>8,end&255],(i+1)*8);
  });
  return live?new OkiSlots425(rom):replaySlots('driver','4.25',rom);
}

function trace(early,source,table,mixed=false,lengths,boundary=false,live=false){
  const version=early?'2.00':'4.25', base=early?0x1f16:0x23b6, bank=early?0x10db:0x1222;
  const bytes=assembleSong(source.join('\n'),{version,base});
  const patch={};
  bytes.forEach((v,i)=>patch[base+i]=v);
  table.forEach((v,i)=>patch[bank+i]=v);
  const phrases=mixed?[1,2,3,4]:[];
  const okiInstrumentTable=mixed?Uint8Array.from([0,...phrases].flatMap(v=>[128,v,0,0])):undefined;
  okiInstrumentTable?.forEach((v,i)=>patch[0x2222+i]=v);
  const score=Cps1Score.fromBinary(bytes,{version,base,fmInstrumentTable:table,okiInstrumentTable});
  const audible=new Set(), slots=early?null:lengths?phraseSlots(lengths,live):new OkiSlots425(), expected=[];
  const clock=new PlaybackClock();
  let edge,tiedLead;
  const polls=[],starts=[];
  while(!score.ended){
    const frame=mixed?clock.advance(score,{live:true}):score.stepTick();
    if(frame.fault) throw Error(frame.fault.message);
    if(lengths && !live) slots.seek(Math.round(frame.timeMs*44.1));
    // Only the edge probe has exactly two attacks.
    // Record the nominal mask before production dispatch predicts the poll.
    if(boundary && frame.tick>0 && frame.instructions.some(e=>e.slot==='OKI1' && e.mnemonic==='NOTE')){
      if(edge) throw Error('Unexpected extra attack');
      edge={pollTicks:densePollTicks425(frame.tick),nominalMask:slots.busy};
    }
    for(const [,result] of dispatchTick(frame,audible,version,phrases,1,0,slots)){
      for(const {register,value} of result.writes) expected.push([mixed?frame.timeMs/16:frame.tick,register,value]);
      for(const byte of result.commands) expected.push([frame.timeMs/16,0xf002,byte]);
    }
    if(frame.timeMs===96 && slots?.firstPoll?.tied)tiedLead=true;
    if(!frame.subtick && slots?.firstPoll?.pollClocks && slots.firstPoll.duration===frame.tick+3)
      polls.push([slots.firstPoll.update,slots.firstPoll.pollClocks]);
    if(!frame.subtick && frame.tick>=48 && slots?.firstPoll?.slide?.cost){
      slots.firstPoll.voices.forEach(({due,wait,start},i)=>{
        if(due-wait===frame.tick)starts.push([frame.timeMs/16,i,start]);
      });
    }
  }
  return {early,patch,expected,edge,polls,tiedLead,...(starts.length?{starts}:{})};
}
const trials=[];
// SF2CE short-phrase control. Rechecked from MAME timestamps in every trial.
const edges=[[352,291,248,204],[662,601,558,514],[1391,1330,1287,1243],[2847,2786,2743,2699]];
if(process.argv[2]==='--timer-edge-lfo'){
  // FM2 commands before END. Independently vary work before OKI3
  // without changing the score tempo or issuing extra chip writes.
  const ops=['GATE 192','TOGGLE_TABLE','NEXT_TABLE','TEMPO 256','OCTAVE 3','NOTE_STATE 0','PAN 0'];
  const costs=[625,437,415,894,979,659,606];
  const counts=[
    [0,5,1,0,0,2,0],
    [1,0,0,0,0,5,0],
    [1,0,4,0,1,1,0],
    [0,0,0,1,0,0,5],
    [0,2,1,0,0,4,0],
    [0,0,1,1,2,1,0],
    [0,0,3,3,0,0,0],
    [0,2,5,0,1,0,0],
    [0,3,2,2,0,0,0],
    [0,6,1,1,0,0,0],
    [1,0,2,0,0,1,3],
    [0,9,0,0,0,0,0],
    [1,0,2,1,1,0,1],
    [0,0,0,0,2,3,0],
    [0,0,2,2,0,2,0],
    [0,1,1,1,1,0,2]
  ];
  const rhythm=Array.from({length:4},(_,i)=>Array(24>>i).fill(i+1));
  for(const row of counts)for(const reverse of [false,true]){
    const controls=row.flatMap((n,i)=>Array(n).fill(ops[i]));
    if(reverse)controls.reverse();
    const work=row.reduce((total,n,i)=>total+n*costs[i],0);
    const trial=phase('tremolo',true,2,[2,3,4,5,6,7,8],[1,2,3,4],0,
      [602,1200,1428,4700],0,rhythm,undefined,42,1,1,undefined,undefined,undefined,undefined,controls);
    trials.push({...trial,rhythm,cycles:true,work});
  }
}else if(process.argv[2]==='--mixed-group-lfo'){
  const writers=[2,3,4,5,6,7,8];
  const rhythm=Array.from({length:4},(_,i)=>Array(24>>i).fill(i+1));
  for(const tempoChange of [160,224])for(const group of [[2,3],[2,4,6],[3,5,7],writers]){
    for(let mask=1;mask<16;mask++){
      const last=32-Math.clz32(mask);
      const fmLast=group.at(-1)>2*(last-1);
      const tempoVoice=rhythm.map((_,i)=>mask&(1<<i)?(!fmLast && i+1===last?tempoChange:192+i):0);
      const lengths=tempoChange===160?[301,600,1202,2350]:[241,418,838,1683];
      const throughThird=group.filter(ch=>ch<=4).length+tempoVoice.slice(0,3).filter(Boolean).length;
      const boundary=(tempoChange===160?1199:835)-(throughThird-5);
      for(const third of throughThird>=5?[lengths[2],boundary-1,boundary]:[lengths[2]]){
        lengths[2]=third;
        const trial=phase('tremolo',true,2,writers,[1,2,3,4],0,lengths.map(n=>2*n),0,rhythm,tempoChange,18,tempoVoice,1,208,group[0],group.slice(1));
        trials.push({...trial,rhythm,cycles:true,tempoChange,changeTick:18,tempoVoice,restoreVoice:1,fmTempo:208,fmWriter:group[0],group});
      }
    }
  }
}else if(process.argv[2]==='--fm-group-lfo'){
  const writers=[2,3,4,5,6,7,8];
  const rhythm=Array.from({length:4},(_,i)=>Array(24>>i).fill(i+1));
  for(const tempoChange of [160,224])for(let mask=1;mask<128;mask++){
    const group=writers.filter((_,i)=>mask&(1<<i));
    if(group.length<3)continue;
    const tempoVoice=[0,0,0,0];
    const lengths=tempoChange===160?[301,600,1202,2350]:[241,418,838,1683];
    const trial=phase('tremolo',true,2,writers,[1,2,3,4],0,lengths.map(n=>2*n),0,rhythm,tempoChange,18,tempoVoice,1,208,group[0],group.slice(1));
    trials.push({...trial,rhythm,cycles:true,tempoChange,changeTick:18,tempoVoice,restoreVoice:1,fmTempo:208,fmWriter:group[0],group});
  }
}else if(['--slide-lfo','--redirect-lfo','--long-redirect-lfo','--rate-redirect-lfo','--fractional-redirect-lfo'].includes(process.argv[2])){
  const extraRates=process.argv[2]==='--rate-redirect-lfo';
  const fractional=process.argv[2]==='--fractional-redirect-lfo';
  const longer=fractional || extraRates || process.argv[2]==='--long-redirect-lfo';
  const redirect=longer || process.argv[2]==='--redirect-lfo';
  const writers=[2,3,4,5,6,7,8];
  const rhythm=Array.from({length:4},(_,i)=>Array(24>>i).fill(i+1));
  const rates=fractional?[12,24,48,96]:extraRates?[16,64]:longer?[8,32]:redirect?[32]:[0,32,128];
  for(const tempoChange of [160,224])for(const target of [8,12])
  for(const duration of longer?[2,3]:[1])for(const rate of rates){
    for(const restoreVoice of [1,2]){
      const fmTempo=restoreVoice===1?tempoChange:208;
      const tempoVoice=rhythm.map((_,i)=>i+1===restoreVoice?(fmTempo===208?tempoChange:208):0);
      const slide={target,rate,redirect,duration};
      for(const extra of [0,1,2]){
        const limits=tempoChange===160?[300,591]:[240,409];
        const ticks=[...limits.map(n=>2*(n+extra)),4096,4096];
        const trial=phase('tremolo',true,2,writers,[1,2,3,4],0,ticks,0,rhythm,tempoChange,48,tempoVoice,restoreVoice,fmTempo,1,'tie',slide);
        trials.push({...trial,rhythm,cycles:true,tempoChange,changeTick:48,tempoVoice,restoreVoice,fmTempo,fmWriter:1,secondWriter:'tie',slide});
      }
    }
  }
}else if(process.argv[2]==='--fm-pair-lfo'){
  const writers=[2,3,4,5,6,7,8];
  const rhythm=Array.from({length:4},(_,i)=>Array(24>>i).fill(i+1));
  for(const tempoChange of [160,224]){
    const add=(fmWriter,secondWriter,restoreVoice)=>{
      const tied=secondWriter==='tie';
      const changeTick=tied?48:18;
      const fmTempo=tied && restoreVoice===1?tempoChange:208;
      const values=rhythm.map((_,i)=>tied && i+1===restoreVoice?(fmTempo===208?tempoChange:208):0);
      const limits=tied ?
        (tempoChange===160?[300,592,2048,2048]:[240,410,2048,2048]) :
        (tempoChange===160?[300,599,1201,2349]:[240,417,837,1682]);
      for(const extra of [0,1,2]){
        const ticks=limits.map(n=>2*(n===2048?n:n+extra));
        const trial=phase('tremolo',true,2,writers,[1,2,3,4],0,ticks,0,rhythm,tempoChange,changeTick,values,restoreVoice,fmTempo,fmWriter,secondWriter);
        trials.push({...trial,rhythm,cycles:true,tempoChange,changeTick,tempoVoice:values,restoreVoice,fmTempo,fmWriter,secondWriter});
      }
    };
    add(1,'tie',1);
    add(1,'tie',2);
    for(let a=2;a<8;a++)for(let b=a+1;b<=8;b++)add(a,b,1);
  }
}else if(process.argv[2]==='--fm-writer-lfo'){
  const writers=[2,3,4,5,6,7,8];
  const rhythm=Array.from({length:4},(_,i)=>Array(24>>i).fill(i+1));
  for(let fmWriter=1;fmWriter<=8;fmWriter++)for(const tempoChange of [160,224]){
    const changeTick=fmWriter===1?48:18;
    for(let tempoVoice=1;tempoVoice<=(fmWriter===1?2:4);tempoVoice++){
      const fmTempo=fmWriter>2*(tempoVoice-1)?tempoChange:208;
      const values=rhythm.map((_,i)=>i+1===tempoVoice?(fmTempo===208?tempoChange:208):0);
      const limits=fmWriter===1 ?
        (tempoChange===160?[300,592,2048,2048]:[240,410,2048,2048]) :
        (tempoChange===160?[300,599,1201,2349]:[240,417,837,1682]);
      for(const extra of [0,1,2]){
        const ticks=limits.map(n=>2*(n===2048?n:n+extra));
        const trial=phase('tremolo',true,2,writers,[1,2,3,4],0,ticks,0,rhythm,tempoChange,changeTick,values,tempoVoice,fmTempo,fmWriter);
        trials.push({...trial,rhythm,cycles:true,tempoChange,changeTick,tempoVoice:values,restoreVoice:tempoVoice,fmTempo,fmWriter});
      }
    }
  }
}else if(process.argv[2]==='--mixed-tempo-lfo'){
  for(const count of [1,8])for(const tempoChange of [160,224])for(let rotation=0;rotation<4;rotation++){
    const writers=Array.from({length:count-1},(_,i)=>i+2);
    const rhythm=Array.from({length:4},(_,i)=>{
      const n=(i+rotation)%4;
      return Array(24>>n).fill(n+1);
    });
    const active=rhythm.flatMap(([n],i)=>n<=2?[i+1]:[]);
    // FM1 controls at the idle boundary for each of the two active voices.
    const limits=tempoChange===160 ?
      [[300,599],[301,599],[300,598],[604,292],[605,292],[604,292],
       [295,596],[296,596],[295,595],[297,598],[298,598],[297,597]] :
      [[240,417],[241,417],[240,416],[422,232],[423,232],[422,231],
       [235,414],[236,414],[235,413],[236,416],[237,416],[236,415]];
    for(const mask of [1,2,3]){
      const selected=active.filter((v,i)=>mask&(1<<i));
      const fmLast=selected.at(-1)===1;
      const fmTempo=fmLast?tempoChange:208;
      const tempoVoice=rhythm.map((_,i)=>selected.includes(i+1)?(fmLast?208:tempoChange):0);
      const restoreVoice=selected.at(-1);
      for(const extra of [0,1]){
        const lengths=[2048,2048,2048,2048];
        active.forEach((v,i)=>lengths[v-1]=limits[rotation*3+mask-1][i]+extra);
        const trial=phase('tremolo',true,2,writers,[1,2,3,4],0,lengths.map(n=>2*n),0,rhythm,tempoChange,48,tempoVoice,restoreVoice,fmTempo);
        trials.push({...trial,rhythm,cycles:true,tempoChange,changeTick:48,tempoVoice,restoreVoice,fmTempo});
      }
    }
  }
}else if(['--writer-lfo','--handoff-lfo'].includes(process.argv[2])){
  // Last idle byte counts at the first post-change attack (FM1, OKI4 writes TEMPO).
  const limits={
    160:[301,602,1206,2355],176:[301,541,1084,2112],208:[240,480,902,1809],
    224:[240,420,842,1688],240:[240,420,781,1566],
  };
  const handoff=process.argv[2]==='--handoff-lfo';
  for(const count of handoff?[1,8]:[1,2,3,4,5,6,7,8]){
    const rhythm=Array.from({length:4},(_,i)=>Array(24>>i).fill(i+1));
    const writers=Array.from({length:count-1},(_,i)=>i+2);
    for(const tempoChange of handoff?[160,224]:[160,176,208,224,240]){
      const add=(tempoVoice,restoreVoice=tempoVoice)=>{
        const trial=phase('tremolo',true,2,writers,[1,2,3,4],0,limits[tempoChange].map(n=>2*n),0,rhythm,tempoChange,42,tempoVoice,restoreVoice);
        trials.push({...trial,rhythm,cycles:true,tempoChange,tempoVoice,restoreVoice});
      };
      for(let a=1;a<=4;a++){
        if(!handoff){add(a);continue;}
        for(let b=1;b<=4;b++){
          if(a===b)continue;
          add(a,b);
          if(a>b)continue;
          const pair=value=>[1,2,3,4].map(v=>v===a?208:v===b?value:0);
          add(pair(tempoChange),b);
          add(a,pair(256));
          add(pair(tempoChange),pair(256));
        }
      }
      if(handoff){
        add([176,240,208,tempoChange],[160,224,208,256]);
        for(let skip=0;skip<4;skip++){
          const triple=last=>{
            const values=[176,208,last];
            values.splice(skip,0,0);
            return values;
          };
          add(triple(tempoChange),triple(256));
        }
      }
    }
  }
}else if(process.argv[2]==='--fraction-lfo'){
  // Longest last-idle lengths during each 24-tick change, measured
  // with the FM1 control. OKI1 must attack on both TEMPO ticks.
  const limits={
    30:[[241,420,842,1567],[423,844,1570,236],[847,1573,238,416]],
    42:[[241,420,842,1688],[423,845,1690,236],[847,1693,237,417],[1696,239,418,840]],
    54:[[241,420,842,1567],[423,845,1570,236],[847,1572,237,417]],
  };
  for(let count=1;count<=8;count++)for(const changeTick of [30,42,54]){
    for(let rot=0;rot<(changeTick===42?4:3);rot++){
      const rhythm=Array.from({length:4},(_,i)=>{
        const shift=(i+rot)%4;
        return Array(24>>shift).fill(1+shift);
      });
      const writers=Array.from({length:count-1},(_,i)=>i+2);
      for(const extra of [0,1]){
        const ticks=limits[changeTick][rot].map(n=>2*(n+extra));
        const trial=phase('tremolo',true,2,writers,[1,2,3,4],0,ticks,0,rhythm,224,changeTick);
        trials.push({...trial,rhythm,cycles:true,tempoChange:224,changeTick});
      }
    }
  }
}else if(['--cycles-lfo','--loads-lfo','--tempo-lfo','--tempo-loads-lfo'].includes(process.argv[2])){
  const tempoRun=process.argv[2].startsWith('--tempo');
  for(const count of process.argv[2].endsWith('loads-lfo')?[2,3,5,6]:[1,4,7,8])for(let rot=0;rot<4;rot++){
    const rhythm=Array.from({length:4},(_,i)=>{
      const shift=(i+rot)%4;
      return Array(24>>shift).fill(1+shift);
    });
    const writers=Array.from({length:count-1},(_,i)=>i+2);
    const limits=[[180,358,720,1446],[362,723,1448,172],[726,1451,174,354],[1454,177,356,718]];
    const slow=[[239,479,962,1930],[361,722,1448,2901],[482,965,1933,231],[725,1450,2904,353],
      [968,1935,234,474],[1453,2906,355,717],[1938,236,477,960],[2909,358,719,1445]];
    for(let extra=0;extra<4;extra++){
      const mode=extra>>1;
      const tempoChange=tempoRun?[192,128][mode]:undefined;
      const base=tempoRun?slow[2*rot+mode]:limits[rot];
      const ticks=base.map(n=>2*(n+(tempoRun?2*(extra%2):extra)));
      const trial=phase('tremolo',true,2,writers,[1,2,3,4],0,ticks,0,rhythm,tempoChange);
      trials.push({...trial,rhythm,cycles:true,tempoChange});
    }
  }
}else if(process.argv[2]==='--rhythm-lfo'){
  const limits=[
    [[726,723,720,718],[180,359,720,1446],[362,723,1448,172],[726,1451,174,354],[1454,177,356,718]],
    [[726,722,718,715],[180,358,718,1443],[362,722,1446,169],[726,1450,172,351],[1454,176,354,715]],
    [[726,722,718,713],[180,358,718,1441],[362,722,1446,167],[726,1450,172,349],[1454,176,354,713]],
    [[726,722,718,713],[180,358,718,1441],[362,722,1446,167],[726,1450,172,349],[1454,176,354,713]]
  ];
  for(const [index,count] of [1,4,7,8].entries())for(let rot=0;rot<5;rot++){
    const rhythm=Array.from({length:4},(_,i)=>rot===0?[3,3,5]:[1+(i+rot-1)%4,5]);
    const writers=Array.from({length:count-1},(_,i)=>i+2);
    for(const mask of [0,5,10,15]){
      const trial=phase('tremolo',true,2,writers,[1,2,3,4],mask,limits[index][rot].map(n=>2*n),0,rhythm);
      trials.push({...trial,rhythm});
    }
  }
}else if(process.argv[2]==='--mask-lfo'){
  // Independent 2048-byte controls: [first, second] last-idle byte
  // lengths per delay. Keep the fixture independent of dispatch timing.
  const limits=[
    [[[150,128,124,119],[726,723,721,718]],[[332,310,306,301],[726,723,720,718]],[[696,674,670,665],[726,723,720,718]]],
    [[[150,119,115,110],[726,715,712,709]],[[332,301,297,292],[726,715,712,709]],[[696,665,661,657],[726,715,712,709]]],
    [[[149,119,106,101],[726,715,704,701]],[[331,301,288,283],[726,715,704,701]],[[696,665,652,648],[726,715,704,701]]],
    [[[149,119,97,93],[726,715,695,693]],[[331,301,279,275],[726,715,695,693]],[[696,665,644,640],[726,715,695,693]]],
    [[[149,119,97,84],[726,715,695,685]],[[331,301,279,266],[726,715,695,685]],[[696,665,644,631],[726,715,695,685]]],
    [[[157,126,105,83],[719,707,688,669]],[[331,300,279,257],[726,715,695,676]],[[696,665,644,622],[726,715,695,676]]],
    [[[166,136,114,92],[709,697,678,659]],[[331,300,279,257],[726,715,695,676]],[[695,665,643,621],[726,715,695,676]]],
    [[[176,145,124,102],[699,688,669,649]],[[331,300,279,257],[726,715,695,676]],[[695,665,643,621],[726,715,695,676]]]
  ];
  for(const [index,leads] of limits.entries()){
    const writers=Array.from({length:index},(_,i)=>i+2);
    for(let priorMask=0;priorMask<16;priorMask++){
      const delay=1+(priorMask+index)%3;
      const [first,second]=leads[delay-1];
      const ticks=first.map((n,i)=>2*(priorMask&(1<<i)?second[i]:n));
      const increment=priorMask & ((priorMask+index)%2?5:10);
      const trial=phase(delay%2?'vibrato':'tremolo',true,delay,writers,
        [1,2,3,4],increment,ticks,2);
      trials.push({...trial,boundaryAttack:2,priorMask});
    }
  }
  // Longer lead, alternating voices on either side of each boundary.
  const long=[
    [[1424,1402,1398,1393],[726,723,720,718]],
    [[1424,1393,1380,1376],[726,715,704,701]],
    [[1424,1393,1372,1359],[726,715,695,685]],
    [[1423,1393,1371,1349],[726,715,695,676]],
  ];
  for(const [index,pair] of long.entries()){
    const writers=Array.from({length:2*index},(_,i)=>i+2);
    for(const [attack,bytes] of pair.entries())for(const mask of [5,10]){
      const trial=phase('tremolo',true,4,writers,[1,2,3,4],mask,bytes.map(n=>n*2),attack+1);
      trials.push({...trial,boundaryAttack:attack+1});
    }
  }
}else if(process.argv[2]==='--stop-lfo'){
  // Last idle bytes at the second retrigger, measured with 2048-byte controls.
  const limits=[
    [[726,715,712,709],[726,715,712,709],[726,715,712,709]],
    [[726,715,695,693],[726,715,695,693],[726,715,695,693]],
    [[719,707,688,669],[726,715,695,676],[726,715,695,676]],
    [[699,688,669,649],[726,715,695,676],[726,715,695,676]],
  ];
  for(const count of [2,4,6,8]){
    for(const [index,bytes] of limits[count/2-1].entries()){
      const delay=index+1;
      for(const variant of ['all','upper','lower'])for(const mask of [5,10]){
        const priorMask=variant==='all'?15:mask;
        const target=mask & (variant==='all'?15:variant==='upper'?12:3);
        const ticks=bytes.map((n,i)=>priorMask&(1<<i)?2*n:36);
        const trial=phase(delay%2?'vibrato':'tremolo',true,delay,Array.from({length:count-1},(_,i)=>i+2),
          [1,2,3,4],target,ticks,2);
        trials.push({...trial,boundaryAttack:2,priorMask});
      }
    }
  }
}else if(process.argv[2]==='--repeat-lfo'){
  // Last idle byte lengths from independent 18-byte MAME controls.
  const limits=[
    [[150,119,115,110],[332,301,297,292],[696,665,661,657],[1424,1393,1389,1385],[726,715,712,709]],
    [[149,119,97,93],[331,301,279,275],[696,665,644,640],[1424,1393,1372,1368],[726,715,695,693]],
    [[157,126,105,83],[331,300,279,257],[696,665,644,622],[1424,1393,1372,1350],[726,715,695,676]],
    [[176,145,124,102],[331,300,279,257],[695,665,643,621],[1423,1393,1371,1349],[726,715,695,676]],
  ];
  for(const count of [2,4,6,8]){
    for(const [index,bytes] of limits[count/2-1].entries()){
      const delay=Math.min(index+1,4);
      for(const mask of [5,10]){
        const trial=phase(delay%2?'vibrato':'tremolo',true,delay,Array.from({length:count-1},(_,i)=>i+2),
          [1,2,3,4],mask,bytes.map(n=>2*n),index===4?2:1);
        trials.push({...trial,boundaryAttack:index===4?2:1});
      }
    }
  }
}else if(['--restart-lfo','--edge-lfo'].includes(process.argv[2])){
  for(const [mode,delay] of [['vibrato',1],['tremolo',2],['vibrato',3],['tremolo',4]])
    for(let mask=0;mask<16;mask++)
      trials.push(phase(mode,true,delay,[2,3,4,5,6,7,8],[1,2,3,4],mask,
        process.argv[2]==='--edge-lfo'?edges[delay-1]:undefined));
}else if(process.argv[2]==='--oki-lfo'){
  const dense=[2,3,4,5,6,7,8];
  for(const [writers,delay] of [[dense,3],[[2,8],3],[[2,3,6,7,8],4],[[2,5,8],4]]){
    for(const oki of [[1],[2],[3],[4],[1,2,3,4],[2,4]])
      trials.push(phase(delay===4?'tremolo':'vibrato',true,delay,writers,oki));
  }
  for(const oki of [[1,2],[1,3],[1,4],[2,3],[3,4],[1,2,3],[1,2,4],[1,3,4],[2,3,4]])
    trials.push(phase('vibrato',true,3,dense,oki));
  trials.push(phase('tremolo',true,4,dense,[1,2,3,4]));
}else if(process.argv[2]==='--multi-lfo'){
  for(const writers of [[2,3],[3,4],[2,4],[2,8],[2,3,4,5,6,7,8],[4,6,7],[2,5,8],[3,5,6,8]])
    for(const delay of [3,4]) trials.push(phase(delay===3?'vibrato':'tremolo',true,delay,writers));
}else if(process.argv[2]==='--phase-lfo'){
  for(const mode of ['vibrato','tremolo'])
    for(const delay of [3,4])
      for(const reset of [false,true]) trials.push(phase(mode,reset,delay));
}else for(const early of [true,false]){
  if(process.argv[2]==='--tie-lfo'){
    for(const mode of ['vibrato','tremolo'])
      for(const competing of [false,true]) trials.push(tied(early,mode,competing));
  }else trials.push(fixture(early));
}
console.log(JSON.stringify(trials));
