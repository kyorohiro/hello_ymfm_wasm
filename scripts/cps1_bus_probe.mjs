// SPDX-License-Identifier: BSD-3-Clause
// Original simultaneous attacks. Use the Synth's 2.00 and 4.25 driver routing.
import {readFileSync} from 'node:fs';
import {okiRhythm} from './cps1_oki_rhythm.mjs';
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';
import {PlaybackClock} from '../docs/synth-cps1/sequencer/audition-clock.js';
import {sf2ceElapsed,sf2ceLoopClocks} from '../docs/synth-cps1/timed-audio.js';
import {appendOkiBatch,dispatchTick,duetTable,effectRetries} from '../docs/synth-cps1/sequencer/dispatch.js';
import {demoFm200,demoFm425} from '../docs/synth-cps1/sequencer/fm-audition.js';
import {OkiSlots425,okiStop425,replaySlots} from '../docs/synth-cps1/sequencer/oki-audition.js';
import {Cps1Score} from '../docs/synth-cps1/sequencer/score.js';
import {slotOrder} from '../docs/synth-cps1/sequencer/song-header.js';

const replaceLoop=process.argv[2]==='--poly-replace425';
const resumeLoop=replaceLoop || process.argv[2]==='--poly-resume425';
const timing=resumeLoop || ['--retry425','--skip425','--active425','--mixed425','--phase425','--holdout425','--steady425','--alternate425','--tempo425','--change425','--gate425','--duration425','--table425','--table-edge425','--rhythm425','--poly425','--poly-busy425','--poly-effect425'].includes(process.argv[2]);
// Match sample_image() in probe_cps1_hoot.py. Use the same busy
// calculation as trace export, without feeding MAME status back in.
function replayBank(lengths) {
  const rom=new Uint8Array(0x40000);
  lengths.forEach((size,i)=>{
    const start=(i+1)*0x1000, end=start+size-1;
    rom.set([start>>16,start>>8,start,end>>16,end>>8,end],(i+1)*8);
    rom.fill(0x19,start,end+1);
  });
  return replaySlots('driver','4.25',rom);
}

function fixture(early,tempo,channels,polls,busy=false,voices,middle,changes=[],gate=192,durations,okiDurations,takeover,challenger) {
  const version=early?'2.00':'4.25', base=early?0x1f16:0x23b6;
  const fmInstrumentTable=early?demoFm200:demoFm425;
  const okiInstrumentTable=Uint8Array.from([0,1,2,3,4].flatMap(i=>[128,i,0,0]));
  const makeNotes=values=>values?.map((d,i)=>d<0?'REST '+(-d):'NOTE '+(13+i%3)+', '+d) ?? Array.from({length:['--steady425','--alternate425','--tempo425','--change425','--gate425'].includes(process.argv[2])?12:3},(_,i)=>'NOTE '+(13+i%3)+', 1');
  const notes=makeNotes(durations);
  const drums=Array.isArray(okiDurations?.[0]) ? okiDurations.map(makeNotes)
    : Array(4).fill(okiDurations ? makeNotes(okiDurations) : notes);
  const tracks=slotOrder.flatMap((slot,i)=>{
    if(i<8 && !channels.includes(i+1)) return [];
    if(i>=8 && voices && !voices.includes(i-7)){
      if(i-7<=voices[0] || i-7>=voices[1] || !middle)return [];
      const action=Array.isArray(middle)?middle[i-9]:middle;
      if(action==='setup')return ['TRACK '+slot,'REST 1','INSTR 2','REST 1','VOL 64','REST 1','INSTR 2','VOL 64','REST 1','END'];
      if(action==='wait')return ['TRACK '+slot,'REST 6','END'];
      if(action==='rest')return ['TRACK '+slot,'REST 1','REST 1','REST 1','REST 1','END'];
      if(action==='tie' || action==='tieEffect')return ['TRACK '+slot,'INSTR '+(i-7),'TOGGLE_TIE','REST 1','NOTE 13, 1','NOTE 14, 1','NOTE 15, 1','END'];
      // The effect case keeps the usual notes on the intervening track.
    }
    const setup=i<8?['INSTR 0','OCTAVE 3','GATE '+(Array.isArray(gate)?gate[i]:gate)]:['INSTR '+(i-7)];
    const line=(i<8?notes:drums[i-8]).flatMap((note,index)=>[
      ...changes.filter(([track,attack])=>(track===slot || track==='*') && attack===index+1).map(([, ,value,op='TEMPO'])=>value===null?op:op+' '+value),
      note
    ]);
    return ['TRACK '+slot,'TEMPO '+tempo,...setup,'REST 1',...line,'REST 1','END'];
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
  const effectVoice=Array.isArray(middle)
    ? (middle[0]==='effect' || middle[0]==='tieEffect' ? 2 : 0)
    : middle==='effect'?voices[0]+1:0;
  if(takeover){
    const mask=16<<(takeover-1);
    put(0x228a,resumeLoop?[0x81,5,mask,2,0x80,6,mask,5]:[0x80,5,mask,5]);
    if(resumeLoop)put(0x1152,[0x22,0x8e]); // command $26
    if(replaceLoop){
      put(0x1154,[0x22,0x92]); // command $27
      put(0x2292,[0x81,7,mask,challenger]);
    }
  }
  if(effectVoice)put(0x228a,[0x80,5,16<<(effectVoice-1),5]);
  const score=Cps1Score.fromBinary(bytes,{base,version,fmInstrumentTable,okiInstrumentTable});
  // Legacy boolean fixtures force idle or retain busy until stopped.
  // A length vector instead lets the export clock expire each voice.
  const simulateEnds=Array.isArray(busy);
  const lengths=simulateEnds ? busy : Array(4).fill(busy?2048:2);
  const slots=early ? null : simulateEnds ? replayBank(lengths) : new OkiSlots425();
  const clock=new PlaybackClock(early), expected=[], audible=new Set();
  let end, nextPoll;
  // SF2CE frame 35 lands halfway through update 4. Express the measured
  // trigger latency and the intervening status polls in Timer A periods.
  const timerClocks=14336, z80=3579545;
  const sampleAt=clocks=>Math.round(clocks*44100/z80);
  const ownership=[], priorities=[], savedWrites=[];
  const retries=[],transitions=[],restarts=[],elapsed=[],attackUpdates=[];
  if(effectVoice){
    const commands=slots.effect(effectVoice,5,{priority:5});
    const [retry]=effectRetries([{commands,activeTracks:score.effectTrackCount(effectVoice)}]);
    retries.push([1<<(effectVoice-1),retry.clocks]);
  }
  function recordEffect(update,commands){
    if(resumeLoop)priorities.push([update,slots.slots[takeover-1].priority]);
    const [retry]=effectRetries([{commands,voice:takeover}],score);
    const mask=1<<(takeover-1), stop=commands.length===5;
    retries.push([mask,retry.clocks]);
    if(stop)restarts.push([mask,160]);
    attackUpdates.push(update);
    elapsed.push(stop?[160,160+retry.clocks]:[retry.clocks]);
    for(const value of commands)expected.push([update,0xf002,value]);
  }
  function pollThrough(update){
    while(slots.mask && nextPoll<=4*update){
      slots.seek(sampleAt(nextPoll*timerClocks));
      const busy=slots.busy;
      // Sample the status before the driver visits the returning voice.
      if(resumeLoop && !(busy & slots.mask))
        slots.seek(sampleAt(nextPoll*timerClocks+750+1333*(takeover-1)));
      for(const {commands} of slots.poll(slots.ticket,busy))
        recordEffect(Math.floor(nextPoll/4),commands);
      if(!slots.mask)ownership.push([Math.floor(nextPoll/4),0]);
      if(nextPoll%4)slots.beginUpdate(nextPoll/4);
      nextPoll++;
    }
  }
  while(!score.ended){
    const frame=clock.advance(score,{live:true});
    if(frame.fault) throw Error(frame.fault.message);
    const update=frame.timeMs/16;
    if(frame.tick===12 && !frame.subtick) end=update;
    if(takeover){
      pollThrough(update);
      slots.seek(sampleAt(update*4*timerClocks));
    } else if (simulateEnds) slots.seek(Math.round(frame.timeMs*44.1));
    else if (timing && !busy) slots.busy=0;
    if (polls && Object.hasOwn(polls,update)) slots.busy = polls[update]&15;
    if(takeover && !frame.subtick && (update===4 || (resumeLoop && update===7) || (replaceLoop && update===10))){
      const trigger=(4*update+2)*timerClocks+1754+1423*(takeover-1);
      slots.seek(sampleAt(trigger));
      nextPoll=4*update+3;
      const loop=resumeLoop && update!==7;
      const phrase=update===10?7:update===7?6:5;
      const priority=update===10?challenger:loop?2:5;
      const commands=slots.effect(takeover,phrase,{loop,priority});
      if(loop && (commands.length || slots.deferred)){
        const saved=slots.slots[takeover-1].saved;
        savedWrites.push([update,saved.priority,128+saved.phrase,16<<(takeover-1)]);
      }
      if(commands.length || slots.deferred)slots.sent();
      if(commands.length){
        ownership.push([update,slots.mask]);
        recordEffect(update,commands);
      }
    }
    const commands=[],delays=[];
    for (const [event,result] of dispatchTick(frame,audible,version,[1,2,3,4],1,0,slots)) {
      if(timing)appendOkiBatch(commands,delays,result);
      if(result.restartClocks)restarts.push([result.commands[0]>>3,result.restartClocks]);
      if(result.delayClocks){
        const gaps=event.mnemonic==='OKI retry'?retries:transitions;
        gaps.push([result.commands.at(-1)>>4,result.delayClocks]);
      }
      for(const value of result.commands) expected.push([update,0xf002,value]);
      for(const {register,value} of event.fmPreview?.writes ?? []) expected.push([update,register,value]);
    }
    if(delays.length){
      attackUpdates.push(update);
      let work=0;
      elapsed.push(delays.map(d=>sf2ceElapsed(work+=d.clocks,commands,delays[0].phase)));
    }
  }
  if(resumeLoop)pollThrough(90); // include two more loops after the score ends
  const checks=takeover?{ownership}:{};
  if(resumeLoop)checks.priorities=priorities;
  if(replaceLoop)checks.savedWrites=savedWrites;
  if(changes.length || durations || process.argv[2]==='--gate425')checks.attackUpdates=attackUpdates;
  if(durations || process.argv[2]==='--gate425')
    checks.keyUpdates=expected.filter(([,register])=>register===8).map(([u,,value])=>[u,value]);
  return {...checks,name:'bus-'+tempo+'-'+channels.join(''),early,patch,end,expected,...(timing?{retries,transitions,restarts,elapsed,lengths}:{})};
}

if(process.argv[2]==='--alternating425'){
  const base=0x23b6,version='4.25',patch={};
  const tempo=Number(process.argv[4]??96),fm=JSON.parse(process.argv[5]??'0');
  const gates=JSON.parse(process.argv[7]??'192');
  const masks=JSON.parse(process.argv[8]??'null'),offset=JSON.parse(process.argv[9]??'0');
  const pattern=okiRhythm(false,true,tempo,fm,Number(process.argv[6]),gates,masks,offset);
  const bytes=assembleSong(pattern,{base,version});
  if(fm)demoFm425.forEach((v,i)=>patch[0x1222+i]=v);
  bytes.forEach((v,i)=>patch[base+i]=v);
  duetTable.forEach((v,i)=>patch[0x2222+i]=v);
  const score=Cps1Score.fromBinary(bytes,{base,version,okiInstrumentTable:duetTable,fmInstrumentTable:demoFm425});
  const lengths=[...Array(10).fill(2),Number(process.argv[3]??900)];
  const clock=new PlaybackClock(),expected=[],timing=[],slots=replayBank(lengths),audible=new Set();
  while(!score.ended){
    const frame=clock.advance(score,{live:true});
    if(frame.fault)throw Error(frame.fault.message);
    slots.seek(Math.round(frame.timeMs*44.1));
    const before=expected.length;
    for(const [,result] of dispatchTick(frame,audible,version,[11],1,0,slots)){
      for(const byte of result.commands)expected.push([frame.timeMs/16,byte]);
    }
    if(expected.length>before && slots.alternatingPoll){
      const {pollClock,triggerClock}=slots.alternatingPoll;
      timing.push([pollClock,triggerClock]);
    }
  }
  console.log(JSON.stringify({name:'bus-alternating',early:false,patch,expected,timing,lengths,firstUpdate:0,end:expected.at(-1)[0]+1}));
} else if (process.argv[2]==='--joint425') {
  const batches=[];
  for(const reverse of [false,true])for(let mask=1;mask<=15;mask++){
    const slots=new OkiSlots425();
    for(let voice=1;voice<=4;voice++)slots.effect(voice,5,{loop:true,priority:2});
    const order=reverse?[4,3,2,1]:[1,2,3,4];
    for(const voice of order)slots.effect(voice,5+voice,{priority:5});
    const starts=slots.poll(slots.sent(),15^mask).map(({voice,commands},index)=>{
      const clocks=sf2ceLoopClocks(voice,index);
      const [retry]=effectRetries([{commands}]);
      return {voice,commands,clocks,retry:clocks+retry.clocks};
    });
    batches.push({reverse,mask,starts});
  }
  console.log(JSON.stringify(batches));
} else if (process.argv[2]==='--saved-status') {
  const {name,polls}=JSON.parse(readFileSync(0,'utf8'));
  const [,tempo,channels]=name.split('-');
  const {expected}=fixture(false,Number(tempo),Array.from(channels,Number),polls);
  console.log(JSON.stringify(expected.filter(([,port])=>port===0xf002).map(([u,,v])=>[u,v])));
} else if(resumeLoop || ['--poly425','--poly-busy425','--poly-effect425'].includes(process.argv[2])){
  const steal=resumeLoop || process.argv[2]==='--poly-effect425';
  const banks=process.argv[2]==='--poly425' ? [['poly',false]]
    : [['held',[2048,2048,2048,2048]],['mixed-length',[2048,300,560,2048]]];
  const batches=[];
  const fast=Array(8).fill(1), medium=Array(4).fill(2), slow=[3,3], cross=[1,2,3,1];
  const patterns=[
    ['outer',[],[fast,slow,medium,fast]],
    ['rotate',[],[slow,medium,fast,cross]],
    ['inner',[],[medium,fast,fast,slow]],
    ['fm1',[1],[fast,medium,slow,cross]],
    ['fm2',[2],[fast,medium,slow,cross]],
    ['fm4',[4],[medium,fast,cross,slow]],
    ['fm6',[6],[fast,slow,medium,fast]],
    ['stagger',[],[medium,[-1,2,2,2,1],medium,[-1,2,2,2,1]]]
  ];
  const cases=replaceLoop ? [0,1,2,4,5,6].flatMap(rank=>[1,2,3,4].map(v=>['chall',[2048,2048,2048,2048,2048,400,2048],v,rank]))
    : resumeLoop ? [400,700].flatMap(size=>[1,2,3,4].map(v=>['resume',[2048,2048,2048,2048,2048,size],v]))
    : steal ? [400,800].flatMap(size=>[1,2,3,4].map(v=>['steal',[2048,2048,2048,2048,size],v])) : banks;
  for(const [prefix,bank,voice,rank] of cases)for(const tempo of steal?[256]:[256,224,128])for(const [name,channels,pattern] of patterns){
    if(replaceLoop && !['outer','fm2'].includes(name))continue;
    if(steal && !['outer','rotate','fm2','fm4'].includes(name))continue;
    const batch=fixture(false,tempo,channels,null,bank,[1,2,3,4],null,[],192,slow,pattern,voice,rank);
    batch.okiUpdates=batch.expected.filter(([,port])=>port===0xf002).map(([update,,value])=>[update,value]);
    batch.name=prefix+'-'+tempo+'-'+name;
    if(steal){
      batch.name=prefix+'-'+name+'-'+bank.at(-1)+'-'+voice;
      if(resumeLoop)batch.resumeLoop=[voice,bank[5]];
      if(replaceLoop){
        batch.name=prefix+'-'+name+'-'+voice+'-'+rank;
        batch.challenger=rank;
      }
      else if(!resumeLoop)batch.takeover=[voice,bank[4]];
    }
    batch.benchSeconds=2;
    batches.push(batch);
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--rhythm425'){
  const batches=[];
  const fast=Array(8).fill(1), medium=Array(4).fill(2);
  for(const tempo of [256,128,224])for(const [name,fm,oki,gate=192] of [
    ['fast-fm',fast,medium],['fast-oki',medium,fast],
    ['half',[3,3],fast,128],['early',[3,3],fast,64],['tail',[3,3],fast,112],
    ['long-fm',[3,3],fast],['cross',[1,2,3,1],[2,1,1,3]]
  ]){
    const batch=fixture(false,tempo,[1],null,false,[1],null,[],gate,fm,oki);
    batch.name='rhythm-'+tempo+'-'+name;
    batch.benchSeconds=2;
    batches.push(batch);
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--table-edge425'){
  const batches=[];
  const changes=[1,2,3,4,5].map(i=>['*',i,null,'NEXT_TABLE']);
  for(const tempo of [256,224,128])for(const edge of [1,7]){
    const batch=fixture(false,tempo,[1,2,3,4,5,6,7],null,false,[1,2,4],null,changes,128,[edge,3,4,5,6,1]);
    batch.name='bus-'+tempo+'-edge'+edge;
    batch.benchSeconds=tempo===128?11:8;
    batches.push(batch);
  }
  for(const tempo of [128,256,224,96])for(const kind of ['nn','rn','nr','rr','chain']){
    const controls=kind==='chain'?changes.slice(0,2):changes.slice(0,1);
    const notes=[kind[0]==='r'?-1:1,kind[1]==='r'?-1:1,1];
    const batch=fixture(false,tempo,[1],null,false,[1],null,controls,128,notes);
    batch.name='zero'+tempo+kind;
    batch.benchSeconds=2;
    batches.push(batch);
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--table425'){
  const batches=[];
  const toggle=i=>['*',i,null,'TOGGLE_TABLE'];
  const once=i=>['*',i,null,'NEXT_TABLE'];
  for(const [name,changes] of [
    ['toggle',[toggle(2),toggle(5)]],
    ['once',[once(2),once(4)]],
    ['both',[toggle(2),once(3),once(4),toggle(6)]]
  ])for(const tempo of [256,192])for(const busy of [false,true]){
    const batch=fixture(false,tempo,[1,2,3,4,5,6,7,8],null,busy,[1,2,3,4],null,changes,192,[1,2,3,2,1,1,2]);
    batch.name+='-'+name+'-'+batch.lengths[0];
    batches.push(batch);
  }
  for(const [name,durations,changes] of [
    ['triplets',[1,2,3,4,5,6,7,1],[toggle(1),toggle(8)]],
    ['dotted',[2,3,4,5,6,1],[1,2,3,4,5].map(once)],
    ['repeat',[2,2,2,1],[once(1),once(1),toggle(2),toggle(2),once(3)]]
  ])for(const tempo of [256,224]){
    const batch=fixture(false,tempo,[1,2,3,4,5,6,7],null,false,[1,2,4],null,changes,128,durations);
    batch.name+='-'+name;
    batch.benchSeconds=8;
    batches.push(batch);
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--duration425'){
  const batches=[];
  for(const slot of ['none','FM1','FM2','FM5'])for(const tempo of [256,200])for(const busy of [false,true]){
    const changes=slot==='none'?[]:[[2,0],[3,128],[4,255],[5,255],[6,86],[7,192]].map(([i,v])=>[slot,i,v,'GATE']);
    const batch=fixture(false,tempo,[1,2,3,4,5,6,7,8],null,busy,[1,2,3,4],null,changes,192,[2,1,3,2,4,1,2,1]);
    batch.name+='-'+slot+'-'+batch.lengths[0];
    batches.push(batch);
  }
  // Change both controls on an attack, including two writes on FM3.
  for(const tempo of [128,240])for(const busy of [false,true]){
    const changes=[['FM3',2,224],['FM3',2,171,'GATE'],['FM2',4,1,'GATE'],
      ['OKI1',4,160],['FM6',4,254,'GATE'],['FM3',5,64,'GATE'],['FM6',6,192]];
    const batch=fixture(false,tempo,[1,2,3,4,5,6,7],null,busy,[1,3,4],null,changes,128,[1,3,2,2,1,3,1]);
    batch.name+='-both-'+batch.lengths[0];
    batches.push(batch);
  }
  // Long notes outlast the synthetic busy phrase. Use the short bank.
  for(const tempo of [256,224])for(const n of [6,8]){
    const fm=Array.from({length:n},(_,i)=>i+1);
    const changes=[['FM1',2,255,'GATE'],['FM4',2,0,'GATE'],['FM6',3,127,'GATE'],
      ['FM1',4,64,'GATE'],['FM2',4,255,'GATE']];
    const batch=fixture(false,tempo,fm,null,false,[1,2,4],null,changes,192,[5,6,7,1,2]);
    batch.name+='-long';
    batch.benchSeconds=8;
    batches.push(batch);
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--gate425'){
  const batches=[];
  for(const tempo of [256,128,224])for(const gate of [128,0,85,86,170,171,255]){
    for(const busy of [false,true]){
      const batch=fixture(false,tempo,[1,2,3,4,5,6,7,8],null,busy,[1,2,3,4],null,[],gate);
      batch.name+='-gate'+gate+'-'+batch.lengths[0];
      batches.push(batch);
    }
  }
  const mixed=[1,63,87,127,169,172,201,254];
  for(const tempo of [96,200,255])for(const n of [6,7,8])for(const busy of [false,true]){
    const fm=Array.from({length:n},(_,i)=>i+1);
    const batch=fixture(false,tempo,fm,null,busy,[1,2,4],null,[],mixed);
    batch.name+='-mixed-'+batch.lengths[0];
    batches.push(batch);
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--change425'){
  const batches=[];
  for(const slot of ['OKI1','FM1','FM2','OKI3','FM6']){
    for(const n of [8,6])for(const busy of [false,true]){
      const fm=Array.from({length:n},(_,i)=>i+1);
      const changes=[[slot,2,128],[slot,5,224],[slot,7,224],[slot,10,256]];
      const batch=fixture(false,256,fm,null,busy,[1,2,3,4],null,changes);
      batch.name+='-'+slot+'-'+batch.lengths[0];
      batches.push(batch);
    }
  }
  // Different initial fraction, missing V3 and multiple writers at one attack.
  for(const busy of [false,true])for(const last of ['FM7','OKI4']){
    const changes=[['FM3',3,160],['OKI2',6,128],[last,6,200],['FM5',9,255]];
    const batch=fixture(false,192,[1,2,3,4,5,6,7],null,busy,[1,2,4],null,changes);
    batch.name+='-double-'+last+'-'+batch.lengths[0];
    batches.push(batch);
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--tempo425'){
  const batches=[];
  for(const tempo of [128,192,224,240,160,96,144,200,255]){
    const voices=[144,200,255].includes(tempo)?[1,2,4]:[1,2,3,4];
    for(const n of [8,7,6])for(const busy of [false,true]){
      const fm=Array.from({length:n},(_,i)=>i+1);
      const batch=fixture(false,tempo,fm,null,busy,voices);
      batch.name+='-v'+voices.join('')+'-'+batch.lengths[0];
      batches.push(batch);
    }
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--alternate425'){
  const batches=[];
  for(const fm of [[1,2,4,5,7,8],[1,2,3,4,6,7,8],[1,2,3,4,5,6,7,8]]) {
    for(const voices of [[1,3,4],[1,2,3],[1,2,3,4]])for(const busy of [false,true]){
      if(fm.length===8 && voices.length===4)continue; // Covered by --steady425.
      const batch=fixture(false,256,fm,null,busy,voices);
      batch.name+='-v'+voices.join('')+'-'+batch.lengths[0];
      batches.push(batch);
    }
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--steady425'){
  const batches=[];
  for(const n of [6,7,8]){
    const fm=Array.from({length:n},(_,i)=>i+1);
    for(const voices of [[1,2,3,4],[1,2,4]])for(const busy of [false,true]){
      const batch=fixture(false,256,fm,null,busy,voices);
      batch.name+='-v'+voices.join('')+'-'+batch.lengths[0];
      batches.push(batch);
    }
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--holdout425'){
  const batches=[];
  for(const fm of [[1,2,4,5,7,8],[1,2,3,4,6,7,8]]) {
    for(const voices of [[1,3,4],[1,2,3]])for(const busy of [false,true]){
      const batch=fixture(false,256,fm,null,busy,voices);
      batch.name+='-v'+voices.join('')+'-'+batch.lengths[0];
      batches.push(batch);
    }
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--phase425'){
  const batches=[];
  for(const n of [6,7,8]){
    const fm=Array.from({length:n},(_,i)=>i+1);
    for(const voices of [[1,2,3,4],[1,2,4],[1,4],[2,3,4]]){
      const batch=fixture(false,256,fm,null,false,voices);
      batch.name+='-v'+voices.join('');
      batches.push(batch);
    }
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--mixed425'){
  const batches=[];
  for(const channels of [[],[1,2,3,4,5,6,7,8]])for(const busy of [false,true]){
    for(const actions of [['rest','tie'],['tie','rest'],['effect','rest'],['tieEffect','rest'],['setup','wait']]){
      const batch=fixture(false,256,channels,null,busy,[1,4],actions);
      batch.name+='-'+actions.join('-')+'-'+batch.lengths[0];
      if(actions[0]==='effect'||actions[0]==='tieEffect'){
        batch.effect=[1,32,5,2048];
        batch.lengths.push(2048);
      }
      batches.push(batch);
    }
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--active425'){
  const batches=[];
  for(const channels of [[],[4]])for(const voices of [[1,3],[2,4]])for(const busy of [false,true]){
    for(const middle of ['rest','tie','effect']){
      const batch=fixture(false,256,channels,null,busy,voices,middle);
      batch.name+='-v'+voices.join('')+'-'+batch.lengths[0]+'-'+middle;
      if(middle==='effect'){
        // Command $25 owns the middle voice before the first BGM attack.
        batch.effect=[voices[0],32,5,2048];
        batch.lengths.push(2048);
      }
      batches.push(batch);
    }
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--skip425'){
  const batches=[];
  for(const channels of [[],[4],[1,2,3,4,5,6,7,8]])for(const voices of [[1,3],[2,4],[1,4]])for(const busy of [false,true]){
    for(const waiting of [false,true]){
      const batch=fixture(false,256,channels,null,busy,voices,waiting?'wait':null);
      batch.name+='-v'+voices.join('')+'-'+batch.lengths[0]+(waiting?'-wait':'');
      batches.push(batch);
    }
  }
  console.log(JSON.stringify(batches));
} else if(process.argv[2]==='--retry425'){
  const layouts=[[1],[2],[3],[4],[5],[6],[7],[8],[1,2,3,4,5,6,7,8]];
  console.log(JSON.stringify(layouts.flatMap(channels=>[false,true].map(busy=>fixture(false,256,channels,null,busy)))));
} else {
  const batches=[];
  for(const early of [true,false]) for(const tempo of [256,128,320]){
    for(const channels of [[1,2,3,4,5,6,7,8],[4]]) batches.push(fixture(early,tempo,channels));
  }
  const result = process.argv[2]==='--oki-stop-table'
    ? Object.fromEntries([0xf2,0xf7].map(cmd=>[cmd,Array.from({length:16},(_,mask)=>okiStop425(cmd,mask))]))
    : batches;
  console.log(JSON.stringify(result));
}
