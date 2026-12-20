// SPDX-License-Identifier: BSD-3-Clause
import {sf2ceLoopTiming,sf2cePoll,sf2cePeriod,sf2ceDispatch,sf2ceRetryShift,sf2ceJointEffects,sf2ceEffectBurst,nextLatch,sf2ceReplacementTiming} from '../docs/synth-cps1/timed-audio.js';
import {dispatchTick} from '../docs/synth-cps1/sequencer/dispatch.js';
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
const channels=process.argv[2]==='--loop-fm' ? ['FM1'] : ['FM1','OKI1'];
const tracks=channels.flatMap(slot=>['TRACK '+slot,'TEMPO 256',
  slot==='FM1'?'INSTR 0':'INSTR 1',slot==='FM1'?'VOL 127':'VOL 8',
  'REST 1',...Array(105).fill('NOTE 13, 1'),'END']);
assembleSong(tracks.join('\n'),{version:'4.25',base:0x23b6}).forEach((v,i)=>patch[0x23b6+i]=v);
const cases=[];
for(const command of [0xf8,0xf9]) for(const speed of [0,1,64,128,255]){
  const states=Array.from({length:281},(_,u)=>fadeState425(command,speed,u));
  cases.push({command,speed,states});
}
function matrix(command) {
  const version='4.25',base=0x23b6;
  const table=new Uint8Array(8*40), source=[];
  for(let ch=0;ch<8;ch++){
    const instrument=record.slice();
    // Algorithm 0 needs nonzero feedback to avoid the table terminator.
    instrument[5]=ch*9 || 8;
    instrument[20]=ch+1;
    if(process.argv.includes('--lfo')){
      instrument.set([0x82+(ch%4)*32,180+ch,20+ch,45-ch],1);
      instrument[6]=0x73;
    }
    table.set(instrument,40*ch);
    source.push('TRACK FM'+(ch+1),'TEMPO 256','GATE 0','VOL '+(127-14*ch),'INSTR '+ch,'REST 1');
    for(let i=0;i<35;i++){
      if(i>=10 && i<34 && (i-10)%3===0) source.push('INSTR '+((ch+1+(i-10)/3)%8));
      source.push('NOTE '+(13+ch)+', 1');
    }
    source.push('END');
  }
  const bytes=assembleSong(source.join('\n'),{version,base});
  const score=Cps1Score.fromBinary(bytes,{version,base,fmInstrumentTable:table});
  const clock=new PlaybackClock(), fade=new MusicFade425(), slots=new OkiSlots425();
  const patch={}, expected=[], audible=new Set();
  bytes.forEach((v,i)=>patch[base+i]=v);
  table.forEach((v,i)=>patch[0x1222+i]=v);
  for(const [index,voice] of [2,4].entries()){
    const addr=0x228a+4*index;
    patch[0x1106+2*(37+index)]=addr>>8;
    patch[0x1107+2*(37+index)]=addr&255;
    [129,5+index,(16<<(voice-1))+2,3].forEach((v,i)=>patch[addr+i]=v);
    slots.effect(voice,5+index,{loop:true,priority:3,attenuation:2});
  }
  for(let u=0;u<=103;u++){
    const frame=clock.advance(score,{live:true});
    if(frame.timeMs!==16*u) throw Error('Unexpected tempo');
    fade.apply(frame);
    const add=w=>expected.push([u,w.register,w.value]);
    for(const [,result] of dispatchTick(frame,audible,version,[],1,0,slots))
      if(u>24) result.writes.forEach(add);
    if(u===24){
      const result=fade.send(command,255,slots);
      result.writes.forEach(add);
      result.commands.forEach(v=>expected.push([u,0xf002,v]));
    }
  }
  // Replay the observed idle reports separately from the FM write stream.
  const effects=[];
  const first=command===0xf8 ? 45 : 46;
  for(const [update,idle] of [[first,2],[first+3,8],[80,2],[83,8]]){
    for(const group of slots.poll(slots.sent(),10^idle))
      for(const value of group.commands) effects.push([update,value]);
  }
  return {command,patch,expected,effects};
}
const mixedWork=process.argv[2]==='--loop-mixed-work';
const rhythmWork=process.argv[2]==='--loop-rhythm-work';
// Frame and timer grid for the SF2CE FM fixtures. Poll 62
// precedes the first shifted command. No trace reads during prediction.
function shiftedEffect(groups,voice,sendFrame,effectLength,songFrame=30,tracks=8){
  const timing=[];
  const hz=3579545;
  // First timer read after the BGM request, relative to the frame-30 run.
  const frames=songFrame-30;
  const periods=Math.ceil((frames*0.016768*hz-11483)/sf2cePeriod);
  const shift=(periods%4+4)%4;
  // Idle passes are 42 clocks. The initial counter phase changes which
  // pass can start the song. See VERIFICATION.md for the fitted range.
  const drift=((6-2*Math.floor(periods/4)-19*shift)%42+42)%42-6;
  const firstPoll=0.520479837521222+(periods*sf2cePeriod+drift)/hz;
  // Incremental clocks per track on update scans:
  // instrument setup, two waits and first attack (table switch).
  const startup=[7837,317,317,7645];
  let now=0,late=48770+drift;
  for(let i=1;i<62;i++){
    const phase=(i+shift)%4,index=Math.floor((i+shift)/4);
    const group=!phase && index<=startup.length
      ? {music:{scan:{update:tracks*startup[index-1]}}}
      : groups[Math.max(1,index)];
    const poll=sf2cePoll(group,phase,0,0,true,late,0,{aligned:true});
    timing[i]={interval:poll.interval};
    now+=poll.interval;
    late=poll.late;
  }
  const origin=firstPoll+now/hz;
  const request=(sendFrame*0.016768-origin)*hz;
  // Latch grid is independent of how much scan work precedes poll 62.
  // Its reference edge is 6403 clocks after the frame-30 first poll.
  const offset=now-6403+drift;
  const latch=Math.ceil((request+offset)/sf2cePeriod)*sf2cePeriod-offset;
  now=0;
  // MAME advances a 7575 Hz stream even between commands. A trigger
  // can land partway through a sample period.
  const streamTick=clocks=>Math.floor((origin+clocks/hz)*7575);
  let manualPoll=null,nextIdle=0,queued=false;
  for(let i=62;i<620;i++){
    const phase=(i+shift)%4,group=groups[Math.floor((i+shift)/4)];
    const mask=manualPoll===null ? 0 : 1<<(voice-1);
    const manual=i===manualPoll;
    const event=sf2ceLoopTiming(group,0,phase,mask,true,late,manual);
    event.busy=streamTick(now)<nextIdle;
    const start=mask && !event.busy && i!==manualPoll+1;
    if(start)nextIdle=streamTick(now+event.clocks)+2*effectLength;
    const scan=dispatch=>sf2cePoll(group,phase,mask,Number(start && !manual),true,late,
      manual ? 280 : 0,{aligned:true,dispatch});
    let poll=scan(0);
    if(queued){
      manualPoll=i+1;
      poll=scan(1092+52*(voice-1));
      queued=false;
    }else if(!mask && now+poll.interval>latch){
      // Empirical cutoff: frame 57 defers with a frame-30 song but
      // not with a frame-38 song. The exact boundary is unknown.
      queued=now+poll.interval-latch<256;
      if(!queued)manualPoll=i+1;
      poll=scan(queued ? 115 : 1207+52*(voice-1));
    }
    timing[i]={...event,interval:poll.interval};
    now+=poll.interval;
    late=poll.late;
  }
  return {timing,manualPoll,latch,origin,shift};
}

const changing=process.argv[2]==='--loop-changing-gates';
const gated=changing || process.argv[2]==='--loop-gate-work';
const independent=gated || process.argv[2]==='--loop-independent-work';
const sparse=independent || process.argv[2]==='--loop-sparse-work';
const light=sparse || process.argv[2]==='--loop-light-work';
const songShift=light || process.argv[2]==='--loop-song-work';
const shifted=songShift || process.argv[2]==='--loop-shift-work';
const sustained=shifted || process.argv[2]==='--loop-sustained-work';
const inherited=['--loop-inherited-stop','--loop-inherited-replace'].includes(process.argv[2]);
const beforeRead=process.argv[2]==='--loop-before-read';
const mixedBurst=process.argv[2]==='--loop-mixed-burst';
const burst=mixedBurst || process.argv[2]==='--loop-effect-burst';
const joint=burst || beforeRead || process.argv[2]==='--loop-joint-effects';
const replacePhase=joint ? 0 : ['--loop-replace','--loop-replace1','--loop-replace2','--loop-replace3'].indexOf(process.argv[2]);
const replace=replacePhase>=0 || process.argv[2]==='--loop-inherited-replace';
const carryPhase=inherited?8:replacePhase>=0?replacePhase:['--loop-group-stop','--loop-carry-stop','--loop-carry2-stop','--loop-carry3-stop'].indexOf(process.argv[2]);
const groupStop=carryPhase>=0;
const loadWork=groupStop || sustained || process.argv[2]==='--loop-load-work';
// Anchor only the sample clock at poll 100. All subsequent poll times,
// busy bits and return pairs are predictions, not copied trace events.
function predictReturns(all,release,burst){
  // In this range every replacement ends at scan 109 or 110.
  const effectBytes=Number(process.argv[3] ?? 63);
  if(!Number.isInteger(effectBytes) || effectBytes<61 || effectBytes>67)
    throw RangeError('Expected 61–67 effect bytes');
  const {writes,dispatchWork,startWork}=burst;
  const origin=0.902865867030539160;
  const tick=t=>Math.floor((origin+t/3579545)*7575);
  const active=new Map(writes.map(({group,times})=>[group.voice,tick(times[1])+2*effectBytes]));
  const polls=[], returns=[];
  let time=0, late=0;
  for(let i=0;i<=10;i++){
    const phase=i&3;
    const groups=i===4 ? release : all;
    let idle=0,starts=0;
    for(const [voice,end] of active){
      if(tick(time)<end)continue;
      idle|=1<<(voice-1);
      const {clocks,retry}=sf2ceLoopTiming(groups[voice-1],starts++,phase,15,false,late);
      returns.push([voice,time+clocks,time+clocks+retry]);
      active.delete(voice);
    }
    polls.push([time,i===0 ? 0 : 15^idle]);
    const poll=sf2cePoll(groups[0],phase,15,i===0?4:starts,i===0 || i===4,late,
      i===1 ? startWork : 0,{dispatch:i===0 ? dispatchWork : 0});
    time+=poll.interval;
    late=poll.late;
  }
  if(active.size)throw Error('Incomplete effect return prediction');
  return {effectBytes,polls,returns};
}

function effectBursts(trial,all,release){
  const result=[];
  function add(targets,priority=10,early=false,window,levels){
    const model=new OkiSlots425();
    for(const group of all)model.effect(group.voice,group.voice+4,{priority:3,loop:true});
    const patch={...trial.patch}, requests=[];
    let pairs=trial.pairs;
    targets.forEach((voice,i)=>{
      const addr=0x229a+i*4;
      patch[0x1158+2*i]=addr>>8;
      patch[0x1159+2*i]=addr&255;
      const level=levels?.[i] ?? (i===targets.length-1 ? priority : 10);
      [128,9+i,8<<voice,level].forEach((v,j)=>patch[addr+j]=v);
      if(early && i<targets.length-1)return;
      if((window==='21' && i===0) || (window==='12' && i===1))return;
      if(requests.length){
        const at=pairs[requests.length][2]-26;
        pairs=pairs.map(([v,a,b])=>[v,a+sf2ceRetryShift(at,a),b+sf2ceRetryShift(at,b)]);
      }
      const commands=model.effect(voice,9+i,{priority:level});
      if(!early || commands.length)requests.push({commands,group:all[voice-1]});
    });
    const schedule=!early && sf2ceEffectBurst(trial.stop,requests);
    const effects=early ? requests.map(r=>({...r,
      times:sf2ceReplacementTiming(trial.stop,r.group,priority===3,0,1)}))
      : schedule.writes;
    const writes=effects.map(({commands,times})=>({commands,times}));
    result.push({...trial,patch,pairs,targets,priority,early,window,levels,writes,
      ...(mixedBurst && predictReturns(all,release,schedule))});
  }
  if(mixedBurst){
    for(let a=1;a<=4;a++){
      const b=a%4+1,c=b%4+1;
      for(const targets of [[a,a,a],[a,a,b],[a,b,a],[a,b,b],[a,b,c]])
        for(const levels of [[10,9,11],[10,11,9],[9,10,11]])
          for(const window of ['111','21','12'])add(targets,levels[2],false,window,levels);
    }
    return result;
  }
  for(let a=1;a<=4;a++)for(let b=1;b<=4;b++){
    add([a,b]);
    for(let c=1;c<=4;c++)add([a,b,c]);
    for(const level of [2,3,9])add([a,a%4+1,b],level,true);
  }
  return result;
}

if(loadWork || rhythmWork || mixedWork || process.argv[2]==='--loop-work'){
  const trials=[];
  const pairs=[[1,1],[1,2],[2,2],[3,2],[4,2],[1,3],[1,4],[5,3],[7,4],[2,1]];
  const mixed=[[1,2,1],[3,2,1],[1,2,2],[3,2,2],[1,1,1],[2,1,1],[1,3,2],[2,1,2],[4,2,1],[5,3,1]];
  const cases=mixedWork ? mixed.flatMap(([ch,v,o])=>
    (o<v ? [18,512] : [18]).map(length=>[ch,v,undefined,o,length]))
    : [...pairs,...[1,64,128,192,255].map(g=>[1,1,g])];
  if(mixedWork)cases.push([1,2,0,1,18,9],[1,2,0,1,18,8,2],[1,1,0,1,18,8,2]);
  // Each letter is one OKI track. FM7 follows the last tested effect retry.
  const rhythms=['R','T','NN','NNN','NNNN','RTN','NTR','TNR'];
  // Matched widths with different FM neighbours before and between OKI pairs.
  // Factors immediately below and at the final-tick release boundary.
  const gateSets=new Map([
    [0x07,[127,191,223]], [0x85,[127,191,223]],
    [0x54,[128,192,224]], [0xa8,[128,192,224]],
    [0x55,[128,192,224,64]], [0xaa,[128,192,224,64]],
    [0x49,[255,255,255]], [0x92,[255,255,255]],
    [0x0b,[1,64,128]], [0x83,[1,64,128]],
  ]);
  if(changing)for(const mask of [0x0f,0xf0,0x87,0x4b])
    gateSets.set(mask,[128,192,224,64]);
  const masks=gated ? [...gateSets.keys()] : independent ? [0x07,0x85,0x54,0xa8,0x55,0xaa,0x0f,0xf0,0x87,0x4b] : [0x85,0x07,0x54,0xa8,0x80,0x01,0x55,0xaa,0x0f,0xf0,0x7f,0xfe];
  const layouts=sparse ? masks.flatMap(fmMask=>[1,2,3,4].map(voice=>({
    fmMask,ch:fmMask.toString(2).match(/1/g).length,voice,pattern:''})))
    : light ? [1,2,3,4,5,6,7].flatMap(ch=>[1,2,3,4].map(voice=>({ch,voice,pattern:''})))
    : shifted ? [1,2,3,4].map(voice=>({ch:8,voice,pattern:''}))
    : loadWork ? (sustained ? [7,8] : [3,4,5,6,7,8]).flatMap(ch=>[1,2,3,4].map(voice=>({ch,voice,pattern:''})))
    : rhythmWork ? rhythms.flatMap(pattern=>[1,2,3].map(voice=>
    ({ch:7,voice,pattern}))) : cases.map(([ch,voice,gate,oki,length,volume,rest])=>
      ({ch,voice,gate,oki,length,volume,rest,pattern:oki ? '-'.repeat(oki-1)+'N' : ''}));
  // Additional placements outside the original FM7 matrix.
  if(rhythmWork)layouts.push({ch:5,voice:1,pattern:'NNNN'},
    {ch:5,voice:2,pattern:'NNNN'},{ch:7,voice:1,pattern:'NNNT'});
  if(sustained && !shifted)for(const effectLength of [80,100,120]){
    for(const voice of [1,2,3,4])layouts.push({ch:8,voice,pattern:'',effectLength});
  }
  for(const {ch,fmMask,voice,gate,oki,effectLength=63,length=18,volume=8,rest=3,pattern} of layouts){
    if(groupStop && (voice!==1 || (inherited && ch!==8)))continue;
    const source=['TRACK FM'+(loadWork ? 1 : ch),'TEMPO 256','INSTR 0','VOL 127',...(gate?['GATE '+gate]:[]),
      'REST 1'];
    // Switch from three to two ticks at poll 100 so the attack at
    // poll 108 inherits load without perturbing the manual launches.
    const notes=Array(105).fill('NOTE 13, 1');
    if(inherited || sustained)notes[inherited ? 7 : 0]='TOGGLE_TABLE';
    source.push(...notes,'END');
    for(const [i,kind] of [...pattern].entries()){
      if(kind==='-')continue;
      source.push('TRACK OKI'+(i+1),'TEMPO 256','INSTR 1','VOL '+volume,
        ...(kind==='T' ? ['TOGGLE_TIE'] : []),
        ...(rest===2 ? ['TOGGLE_TABLE','REST 1','TOGGLE_TABLE'] : ['REST 1']),
        ...Array(105).fill(kind==='R' ? 'REST 1' : 'NOTE 13, 1'),'END');
    }
    const options={version:'4.25',base:0x23b6,fmInstrumentTable:record,
      okiInstrumentTable:Uint8Array.of(128,0,0,0,128,1,0,0)};
    const gatePatterns=[];
    if(independent){
      // Share the startup, then separate attacks, waits and note releases.
      const prefix=['TEMPO 256','INSTR 0','VOL 127','REST 1','TOGGLE_TABLE',...Array(9).fill('NOTE 13, 1')];
      const rest=({0x0f:2,0xf0:2,0x87:3,0x4b:3})[fmMask] ?? 1;
      const parts=[['NOTE 13, 1'],['NOTE 13, 2'],['NOTE 13, 3'],['NOTE 13, 1','REST '+rest]];
      source.length=0;
      let part=0;
      for(let i=0;i<8;i++)if(fmMask & (1<<i)){
        const rhythm=parts[part];
        const factors=[];
        if(gated){
          const first=gateSets.get(fmMask)[part];
          const boundary=[128,192,224,128][part];
          factors.push(first);
          if(changing)factors.push(first===255 ? 0 : first>=boundary ? boundary-1 : boundary);
          gatePatterns.push('FM'+(i+1)+'='+factors.join('/'));
        }
        part++;
        source.push('TRACK FM'+(i+1),...prefix);
        let note=0;
        for(let j=0;j<80;j++){
          const event=rhythm[j%rhythm.length];
          // Rests consume time without advancing the alternation.
          if(gated && event.startsWith('NOTE') && (changing || j===0))
            source.push('GATE '+factors[note++%factors.length]);
          source.push(event);
        }
        source.push('END');
      }
    }
    const bytes=assembleSong(source.join('\n'),options);
    if(loadWork && !independent){
      const pointer=bytes.slice(1,3);
      const mask=fmMask ?? (1<<ch)-1;
      for(let i=0;i<8;i++)bytes.set(mask & (1<<i) ? pointer : [0,0],1+2*i);
    }
    const score=Cps1Score.fromBinary(bytes,options);
    const clock=new PlaybackClock(), slots=new OkiSlots425(), audible=new Set();
    const shiftGroups=[],fmWrites=[],edits={}, timing=[],music={},offsets={};
    // Predict from the initial phase without feeding back observed polls.
    const duration=effectLength*2*132*3579545/1e6;
    // Estimated manual request lateness for this fixture only. The
    // unserviced effect slot moves the first poll by 52 clocks per voice.
    let now=0,late=loadWork ? 1209+52*(voice-1) : 0,nextIdle=duration;
    const overloaded=sustained && ch===8;
    if(overloaded){
      // Calibrated poll 64 after the manual request at poll 62.
      late=18074+52*(voice-1);
      nextIdle=duration+746+1409*(voice-1)-(2*6878+280-570);
    }
    record.forEach((v,i)=>edits[0x1222+i]=v);
    if(pattern)options.okiInstrumentTable.slice(4).forEach((v,i)=>edits[0x2226+i]=v);
    bytes.forEach((v,i)=>edits[options.base+i]=v);
    [0x81,5,16<<(voice-1),3].forEach((v,i)=>edits[0x228a+i]=v);
    for(let tick=0;tick<160;tick++){
      if(tick===(shifted ? 0 : 15))slots.effect(voice,5,{loop:true,priority:3});
      if(length===18)slots.busy &= slots.mask;
      const frame=clock.advance(score,{effectMask:slots.mask});
      const groups=Array.from(dispatchTick(frame,audible,'4.25',[1],1,0,slots));
      if(groupStop && tick===24){
        for(let i=0;i<4;i++){
          const addr=0x228a+i*4;
          edits[0x1150+i*2]=addr>>8;
          edits[0x1151+i*2]=addr&255;
          [129,5+i,16<<i,3].forEach((v,j)=>edits[addr+j]=v);
          if(i)slots.effect(i+1,5+i,{loop:true,priority:3});
        }
        if(replace){
          edits[0x1158]=0x22;
          edits[0x1159]=0x9a;
        }
        let all=slots.loopPairs(score);
        const phase=carryPhase&3;
        const intervals=[];
        let backlog=0;
        for(let step=0;step<carryPhase;step++){
          const prior=sf2cePoll(all[0],step&3,15,0,!(step&3),backlog);
          intervals.push(prior.interval);
          backlog=prior.late;
          if((step&3)===3){
            const update=clock.advance(score,{effectMask:slots.mask});
            Array.from(dispatchTick(update,audible,'4.25',[1],1,0,slots));
            all=slots.loopPairs(score);
          }
        }
        const nextFrame=clock.advance(score,{effectMask:slots.mask});
        Array.from(dispatchTick(nextFrame,audible,'4.25',[1],1,0,slots));
        const nextGroups=slots.loopPairs(score);
        for(let idle=1;idle<=15;idle++){
          if(!(idle & (idle-1)))continue;
          const returning=all.filter(g=>idle & (1<<(g.voice-1)));
          const poll=sf2cePoll(all[0],phase,15,returning.length,!phase,backlog);
          const pairs=returning.map((g,i)=>{
            const {clocks,retry}=sf2ceLoopTiming(g,i,phase,15,!phase,backlog);
            return [g.voice,clocks,clocks+retry];
          });
          for(const [index,[,,retry]] of pairs.entries()){
            const at=retry-26;
            const dispatch=sf2ceDispatch(poll.interval-at,all[0],15,poll,backlog,phase,nextGroups[0]);
            const stop=at+dispatch.delay;
            const adjusted=pairs.map(([v,start,end])=>
              [v,start+sf2ceRetryShift(at,start,backlog),end+sf2ceRetryShift(at,end,backlog)]);
            const trial={ch,idle,index,pairs:adjusted,stop,patch:edits,intervals,recovered:phase>0 && !backlog};
            if(joint){
              if(idle!==15 || index!==0)continue;
              if(burst){
                if(ch===8)trials.push(...effectBursts(trial,all,nextGroups));
                continue;
              }
              for(const secondIndex of beforeRead ? [0] : [1,2,3]){
                const secondAt=adjusted[secondIndex][2]-26;
                const read=nextLatch(secondAt,0);
                const shifted=beforeRead ? adjusted : adjusted.map(([v,a,b])=>[v,a+sf2ceRetryShift(secondAt,a),b+sf2ceRetryShift(secondAt,b)]);
                for(const voice of [1,4])for(const priority of [2,3,9,10,11]){
                  const patch={...edits,0x1158:0x22,0x1159:0x9a,0x115a:0x22,0x115b:0x9e};
                  [128,9,128,10,128,10,8<<voice,priority].forEach((v,j)=>patch[0x229a+j]=v);
                  const model=new OkiSlots425();
                  for(const v of [1,4])model.effect(v,v+4,{priority:3,loop:true});
                  const first=!beforeRead && {group:all[3],commands:model.effect(4,9,{priority:10}),equal:false};
                  const second={group:all[voice-1],commands:model.effect(voice,10,{priority}),
                    equal:!model.slots[voice-1].saved};
                  const effects=beforeRead ? (second.commands.length ? [{...second,
                    times:sf2ceReplacementTiming(stop,second.group,second.equal,0,1)}] : [])
                    : sf2ceJointEffects(stop,first,second,poll,read);
                  const writes=effects.map(({commands,times})=>({commands,times}));
                  trials.push({...trial,patch,voice,priority,beforeRead,secondIndex,shared:read<poll.interval,pairs:shifted,writes});
                }
              }
              continue;
            }
            if(!replace)trials.push(trial);
            else if((idle===15 && index===0) || (idle===5 && index===1)){
              for(const priority of [2,3,10])for(const target of all){
                const {voice}=target;
                const patch={...edits};
                [128,9,8<<voice,priority].forEach((v,j)=>patch[0x229a+j]=v);
                const model=new OkiSlots425();
                model.effect(voice,4+voice,{priority:3,loop:true});
                const commands=model.effect(voice,9,{priority});
                const times=commands.length?sf2ceReplacementTiming(stop,target,priority===3,backlog,dispatch.phase,nextGroups[voice-1]):[];
                trials.push({...trial,patch,voice,priority,commands,times,
                  resume:model.slots[voice-1].saved!=null});
              }
            }
          }
        }
        break;
      }
      if(sparse && tick<75)
        fmWrites.push(groups.flatMap(([,g])=>g.writes.flatMap(w=>[w.register,w.value])));
      const commands=groups.flatMap(([,g])=>g.commands);
      if(commands.length){
        music[4*(tick+1)]=commands;
        offsets[4*(tick+1)]=groups.reduce((n,[item,g])=>
          n+(Number(item.slot.slice(3))<voice ? g.commands.length : 0),0);
      }
      if(tick<(shifted ? 0 : 15))continue;
      const [group]=slots.loopPairs(score);
      if(shifted){shiftGroups[tick+1]=group;continue;}
      for(let phase=0;phase<4;phase++){
        const event=sf2ceLoopTiming(group,0,phase,slots.mask,true,late);
        timing[4*(tick+1)+phase]=event;
        if(!rhythmWork && !loadWork)continue;
        event.busy=now<nextIdle;
        const start=!event.busy && (overloaded || tick!==15 || phase!==1);
        if(start)nextIdle=now+event.clocks+duration;
        // The manual request costs 280 extra clocks, 188 less than
        // an automatic start. Its first follow-up scan cannot restart.
        const manual=loadWork && !overloaded && tick===15 && phase===0;
        if(manual)nextIdle=event.clocks-188+duration;
        const poll=sf2cePoll(group,phase,slots.mask,Number(start),true,late+(manual ? 280 : 0));
        event.interval=poll.interval+(manual ? 280 : 0);
        if(loadWork && !phase && !late && start && !manual && poll.interval>sf2cePeriod){
          // Host writes on the retry sample select, 26 clocks before trigger.
          const at=event.clocks+event.retry-26;
          event.stop=at+sf2ceDispatch(poll.interval-at,group,slots.mask,poll).delay;
        }
        now+=event.interval;
        late=poll.late;
      }
    }
    if(groupStop)continue;
    const trial={ch,voice,gate,oki,length,volume,rest,pattern,overloaded,effectLength,patch:edits,timing,music,offsets};
    if(sparse){
      const songFrame=[24,29,38,40][voice-1];
      trials.push({...trial,fmMask,fmWrites,gate:gatePatterns.join(' ') || gate,songFrame,sendFrame:61,
        ...shiftedEffect(shiftGroups,voice,61,effectLength,songFrame,ch)});
    }else if(light){
      const frames=voice===2 ? [29] : voice===3 ? [38] : [24,31,35,40];
      for(const songFrame of frames)
        trials.push({...trial,songFrame,sendFrame:61,...shiftedEffect(shiftGroups,voice,61,effectLength,songFrame,ch)});
    }else if(songShift){
      for(let songFrame=22;songFrame<=48;songFrame++){
        if(songFrame===30)continue;
        const requests=songFrame>=45 ? [68] : songFrame>=31 && songFrame<=38 ? [57,61] : [61];
        for(const sendFrame of requests)
          trials.push({...trial,songFrame,sendFrame,...shiftedEffect(shiftGroups,voice,sendFrame,effectLength,songFrame)});
      }
    }else if(shifted){
      for(let sendFrame=46;sendFrame<=61;sendFrame++)
        trials.push({...trial,sendFrame,...shiftedEffect(shiftGroups,voice,sendFrame,effectLength)});
    }else trials.push(trial);
  }
  console.log(JSON.stringify(trials));
}else if(process.argv[2]==='--matrix'){
  console.log(JSON.stringify([0xf8,0xf9].map(matrix)));
}else if(process.argv[2]==='--changes'){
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
