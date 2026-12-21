// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {postFmSequence} from './timed-audio.js';

test('SF2CE shared phase resets follow the triggering FM attacks',async t=>{
  let Processor;
  Object.assign(globalThis,{sampleRate:48000,currentFrame:0,
    AudioWorkletProcessor:class {constructor(){this.port={};}},
    registerProcessor(name,ctor){if(name==='cps1-fm')Processor=ctor;},
  });
  t.after(()=>{for(const key of ['sampleRate','currentFrame','AudioWorkletProcessor','registerProcessor'])delete globalThis[key];});
  await import('./fm-worklet.js');
  const wasmBinary=readFileSync(new URL('../generated/ym2151_wasm.wasm',import.meta.url));
  await t.test('prequeued gate survives pause and yields to live writes, Step and Stop',async()=>{
    const fm=new Processor({processorOptions:{wasmBinary}});
    try{
      const ready=await new Promise(resolve=>{fm.port.postMessage=resolve;});
      assert.equal(ready.ready,true);
      const port={postMessage:data=>fm.receive(data,fm.port)};
      const keys=[];
      const write=fm.writeRegister.bind(fm);
      fm.writeRegister=(r,v)=>{
        if(r===8)keys.push([fm.fmFrame,v]);
        write(r,v);
      };
      const play=(value,gateMs,at=currentFrame)=>postFmSequence(port,[{register:8,value,gateMs}],at);
      function render(n){
        while(n>0){
          const size=Math.min(n,128);
          fm.process([],[[new Float32Array(size),new Float32Array(size)]]);
          currentFrame+=size;
          n-=size;
        }
      }
      play(120,16);
      render(256);
      port.postMessage({auditionPaused:true});
      render(512);
      port.postMessage({auditionPaused:false,sequenceShift:512});
      render(513);
      assert.deepEqual(keys,[[0,120],[768,0]]);
      play(0);
      render(1);
      assert.equal(keys.length,2); // late duplicate
      play(0);
      render(1);
      assert.deepEqual(keys.at(-1),[770,0]); // subsequent driver repeat
      keys.length=0;
      play(121,16);
      play(1,undefined,currentFrame+768);
      render(769);
      assert.deepEqual(keys,[[771,121],[1539,1]]);
      assert.equal(fm.released,0);
      play(120,16);
      render(128);
      port.postMessage({auditionPaused:true});
      postFmSequence(port,[{register:8,value:120}]); // manual Step
      port.postMessage({auditionPaused:false});
      render(900);
      assert.deepEqual(keys.slice(2),[[1540,120],[1668,120]]);
      play(120,16);
      render(128);
      port.postMessage({method:'allNotesOff'});
      keys.length=0;
      render(900);
      assert.deepEqual(keys,[]);
    }finally{fm.dispose();currentFrame=0;}
  });
  await t.test('queued slide follows the audio clock and yields to manual pitch and Stop',async()=>{
    const fm=new Processor({processorOptions:{wasmBinary}});
    try{
      await new Promise(resolve=>{fm.port.postMessage=resolve;});
      const port={postMessage:data=>fm.receive(data,fm.port)};
      const pitch=[];
      const write=fm.writeRegister.bind(fm);
      fm.writeRegister=(r,v)=>{
        if(r===40 || r===48)pitch.push([fm.fmFrame,r,v]);
        write(r,v);
      };
      function render(n){
        for(let i=0;i<n;i++){
          fm.process([],[[new Float32Array(128),new Float32Array(128)]]);
          currentFrame+=128;
        }
      }
      const slide=()=>postFmSequence(port,[{register:40,value:62,glide:[[62,48],[62,96]]}],currentFrame);
      slide();
      render(2);
      port.postMessage({auditionPaused:true});
      render(10);
      assert.deepEqual(pitch,[[0,40,62]]);
      port.postMessage({auditionPaused:false,sequenceShift:1280});
      render(5);
      assert.deepEqual(pitch.slice(1),[[768,40,62],[768,48,48]]);
      postFmSequence(port,[{register:40,value:65}]);
      render(8);
      assert.deepEqual(pitch.slice(3),[[896,40,65]]);
      slide();
      render(1);
      port.postMessage({method:'allNotesOff'});
      pitch.length=0;
      render(14);
      assert.deepEqual(pitch,[]);

      // The planned release replaces the fallback gate on the same frame.
      const start=fm.fmFrame;
      fm.writeRegister=(r,v)=>{
        if([8,40,48].includes(r))pitch.push([fm.fmFrame-start,r,v]);
        write(r,v);
      };
      postFmSequence(port,[{register:40,value:62,glide:[[62,48,true],[62,96,true]]},
        {register:48,value:0},{register:8,value:120,gateMs:16}],currentFrame);
      render(13);
      assert.deepEqual(pitch,[
        [0,40,62],[0,48,0],[0,8,120],
        [768,8,0],[768,40,62],[768,48,48],
        [1536,8,0],[1536,40,62],[1536,48,96]
      ]);
    }finally{fm.dispose();currentFrame=0;}
  });
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--phase-lfo']));
  assert.equal(trials.length,8);
  async function render(writes,attack,offsets=[0],stop=false,widths=[]){
    currentFrame=0;
    const processor=new Processor({processorOptions:{wasmBinary}});
    try{
      const ready=await new Promise(resolve=>{processor.port.postMessage=resolve;});
      assert.equal(ready.ready,true);
      const port={postMessage:data=>processor.receive(data,processor.port)};
      const frames=Math.round(sampleRate*0.016);
      // Start the reset on the last device frame of a render quantum.
      const pad=127-(attack*frames)%128;
      const pcm=new Float32Array(pad+(attack+12)*frames);
      const releases=[];
      let generated=0;
      const generate=processor.chip.generateStereo.bind(processor.chip);
      processor.chip.generateStereo=n=>{generated+=n;return generate(n);};
      const write=processor.writeRegister.bind(processor);
      processor.writeRegister=(r,v)=>{
        if(r===1)releases.push([generated,v]);
        write(r,v);
      };
      for(const tick of new Set(writes.map(([t])=>t))){
        // Isolate FM1 while retaining all other Key On writes.
        const rows=writes.filter(([t])=>t===tick);
        const commands=rows.filter(([,r])=>r===0xf002).map(([, ,v])=>v);
        const batch=rows.filter(([,r])=>r!==0xf002).map(([,r,v])=>
          ({register:r,value:r>32 && r<40?v&63:v}));
        postFmSequence(port,batch,pad+tick*frames,commands,tick*16);
      }
      while(currentFrame<pcm.length){
        const left=pcm.subarray(currentFrame,currentFrame+128);
        processor.process([],[[left,new Float32Array(left.length)]]);
        if(currentFrame+left.length===pad+attack*frames+1 && releases.length)
          assert.equal(processor.lfoFrames,Math.round(sampleRate*144/3579545)-1);
        currentFrame+=left.length;
        if(stop && currentFrame===pad+attack*frames+1)processor.receive({method:'allNotesOff'});
      }
      if(writes.some(([,r])=>r===1)){
        const native=frame=>Math.floor(frame*processor.rate/sampleRate);
        const device=clocks=>Math.round(clocks*sampleRate/3579545);
        assert.deepEqual(releases,offsets.flatMap((clocks,i)=>{
          const start=pad+attack*frames+device(clocks);
          return [[native(start),2],[native(start+device(widths[i]??144)),0]];
        }));
      }
      return pcm.subarray(pad);
    }finally{processor.dispose();}
  }
  for(const trial of trials.filter(x=>x.reset)){
    const {mode,delay,expected}=trial;
    const control=trials.find(x=>!x.reset && x.mode===mode && x.delay===delay);
    const attack=delay===3?12:24;
    assert.deepEqual(expected.filter(([,r])=>r!==1),control.expected);
    const i=expected.findIndex(([,r])=>r===1);
    assert.deepEqual(expected.slice(i-1,i+2),[[attack,8,121],[attack,1,2],[attack,1,0]]);
    // With FM1 sensitivity disabled, a reset must have no audible effect.
    const dry=writes=>writes.map(([t,r,v])=>[t,r,r===56?0:v]);
    sampleRate=48000;
    assert.deepEqual(await render(dry(control.expected),attack),await render(dry(expected),attack));
    for(const rate of [44100,48000,96000]){
      sampleRate=rate;
      const plain=await render(control.expected,attack);
      const reset=await render(expected,attack);
      const at=attack*Math.round(sampleRate*0.016);
      const first=reset.findIndex((v,i)=>v!==plain[i]);
      assert.ok(first>=at && first<at+sampleRate*0.016,JSON.stringify({mode,delay,first,at,rate}));
    }
  }

  const multi=JSON.parse(execFileSync(process.execPath,[probe,'--multi-lfo']));
  assert.equal(multi.length,16);
  for(const {writers,expected,offsets,delay,mode} of multi){
    const attack=delay===3?12:24;
    const control=trials.find(x=>x.reset && x.mode===mode && x.delay===delay);
    assert.equal(offsets.length,writers.length);
    if(writers.length===7)assert.deepEqual(offsets,[0,8907,16899,25806,34368,42705,51267]);
    for(const rate of [44100,48000,96000]){
      sampleRate=rate;
      const one=await render(control.expected,attack);
      const many=await render(expected,attack,offsets);
      const second=attack*Math.round(rate*0.016)+Math.round(rate*offsets[1]/3579545);
      const first=many.findIndex((v,i)=>v!==one[i]);
      assert.ok(first>=second && first<second+rate*0.016,JSON.stringify({writers,first,second,rate}));
      if(writers.length===7){
        const stopped=await render(expected,attack,[0],true);
        assert.ok(stopped.subarray(second).every(v=>v===0));
      }
    }
  }

  const mixed=JSON.parse(execFileSync(process.execPath,[probe,'--oki-lfo']));
  assert.equal(mixed.length,34);
  for(const {expected,offsets,widths,delay,oki,writers} of mixed){
    const attack=delay===3?12:24;
    const full=writers.length===7 && oki.length===4;
    if(full){
      assert.deepEqual(offsets,[0,9966,18581,27977,36592,45988,54603]);
      assert.deepEqual(widths,[144,144,144,144,144,714,144]);
    }else assert.ok(widths.every(n=>n===144));
    for(const rate of full?[44100,48000,96000]:[48000]){
      sampleRate=rate;
      const pcm=await render(expected,attack,offsets,false,widths);
      if(full){
        const fmOnly=multi.find(x=>x.delay===delay && x.writers.length===7);
        const control=await render(fmOnly.expected,attack,fmOnly.offsets);
        const first=pcm.findIndex((v,i)=>v!==control[i]);
        const second=attack*Math.round(rate*0.016)+Math.round(rate*8907/3579545);
        assert.ok(first>=second && first<second+rate*0.016);
      }
    }
  }

  const restarts=JSON.parse(execFileSync(process.execPath,[probe,'--restart-lfo']));
  assert.equal(restarts.length,64);
  const boundaries=JSON.parse(execFileSync(process.execPath,[probe,'--edge-lfo']));
  assert.equal(boundaries.length,restarts.length);
  for(const [i,trial] of boundaries.entries()){
    const {edge,lengths,busyMask}=trial;
    assert.equal(busyMask,i%16);
    assert.equal(edge.nominalMask,0);
    assert.equal(edge.pollTicks.length,4);
    assert.deepEqual(lengths,edge.pollTicks.map((n,j)=>Math.floor(n/2)+((busyMask>>j)&1)));
    for(const field of ['expected','offsets','widths'])
      assert.deepEqual(trial[field],restarts[i][field]);
  }
  const controls=new Map();
  for(const {expected,offsets,widths,delay,busyMask} of restarts){
    const attack=3*2**(delay-1);
    const bytes=expected.filter(([t,r])=>t===attack && r===0xf002).map(row=>row[2]);
    const starts=[1,2,4,8].flatMap((bit,i)=>{
      const pair=[129+i,bit<<4];
      return [...(busyMask&bit?[bit<<3]:[]),...pair,...pair];
    });
    assert.deepEqual(bytes,starts);
    const stops=[1,2,4,8].filter(bit=>busyMask&bit).length;
    assert.equal(widths[5],attack===3 || stops>=(attack===24?4:3)?144:714);
    if(attack===12 && busyMask===2)assert.deepEqual(offsets,[0,10010,18625,28021,36636,46032,54647]);
    if(attack===12 && busyMask===15)assert.deepEqual(offsets,[0,10010,18625,28065,36680,46690,54735]);
    for(const rate of busyMask===0 || busyMask===15?[44100,48000,96000]:[48000]){
      sampleRate=rate;
      const pcm=await render(expected,attack,offsets,false,widths);
      if(busyMask===0)controls.set(rate,pcm);
      if(busyMask===15){
        const first=pcm.findIndex((v,i)=>v!==controls.get(rate)[i]);
        const second=attack*Math.round(rate*0.016)+Math.round(rate*9966/3579545);
        assert.ok(first>=second && first<second+rate*0.016);
      }
    }
  }
});

test('SF2CE startup poll is single-use and invalidated by changes of ownership',async()=>{
  const {OkiSlots425}=await import('./sequencer/oki-audition.js');
  const {dispatchTick}=await import('./sequencer/dispatch.js');
  const slots=new OkiSlots425();
  const advance=tick=>Array.from(dispatchTick({tick,timeMs:tick*16,tickComplete:true,
    instructions:[],gateReleases:[]},new Set(),'4.25',[],1,0,slots));
  slots.firstPoll={duration:3,mask:5};
  advance(3);
  assert.equal(slots.savedBusy,5);
  advance(4);
  assert.equal(slots.savedBusy,0);
  for(const cancel of [()=>slots.effect(1,1),()=>slots.stop(1),()=>slots.reset()]){
    slots.firstPoll={duration:6,mask:10};
    cancel();
    assert.equal(slots.firstPoll,null);
  }
});

// Parse Stop only at a command boundary. Trigger bytes can alias Stop.
function stops(expected,tick){
  const bytes=expected.filter(([t,r])=>t===tick && r===0xf002).map(row=>row[2]);
  let mask=0;
  for(let i=0;i<bytes.length;){
    const command=bytes[i++];
    if(command&128)i++;
    else mask|=command>>3;
  }
  return mask;
}

test('SF2CE lighter FM loads and a second boundary after an idle restart',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--repeat-lfo']));
  assert.equal(trials.length,40);
  for(const {expected,delay,busyMask,boundaryAttack,writers,offsets} of trials){
    const first=3*2**(delay-1);
    assert.equal(stops(expected,first),boundaryAttack===1?busyMask:0);
    assert.equal(stops(expected,first+12),boundaryAttack===2?busyMask:delay===4?15:0);
    if(writers.length===5 && delay===1)
      assert.deepEqual(offsets,busyMask===5?[0,9396,18011,28021,36066]:[0,9440,18055,28021,36066]);
  }
});

test('SF2CE second retrigger after four or alternating Stops',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--stop-lfo']));
  assert.equal(trials.length,72);
  for(const {expected,delay,priorMask,busyMask,writers} of trials){
    const first=3*2**(delay-1);
    assert.equal(stops(expected,first),priorMask);
    // Three measured exceptions to the four-Stop byte boundary.
    const earlier=priorMask===5 && busyMask===4 &&
      ((writers.length===3 && delay===1) || (writers.length>=5 && delay===2));
    assert.equal(stops(expected,first+12),earlier?0:busyMask);
  }
});

test('SF2CE all prior Stop masks with one through eight FM tracks',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--mask-lfo']));
  // MAME $05D9 before attack three. One hex digit per prior Stop mask.
  const observed=[
    '0121052581A181A5','00024042080A484A','0121052581A185A5','00020002080A084A',
    '0121012581A185A5','00024042080A480A','0121052581A181A5','00020002080A084A',
  ];
  assert.equal(trials.length,144);
  const covered=new Set();
  for(const {expected,delay,priorMask,busyMask,boundaryAttack,writers,offsets} of trials){
    const first=3*2**(delay-1);
    const count=writers.length+1;
    if(delay===4){
      assert.equal(count%2,1);
      assert.equal(stops(expected,first),boundaryAttack===1?busyMask:0);
      assert.equal(stops(expected,first+12),boundaryAttack===2?busyMask:15);
      continue;
    }
    covered.add(count*16+priorMask);
    assert.equal(stops(expected,first),priorMask);
    assert.equal(stops(expected,first+12),parseInt(observed[count-1][priorMask],16));
    if(count===7 && priorMask===0)assert.equal(offsets[5],46558);
  }
  assert.equal(covered.size,128);
});

test('SF2CE later attacks use each OKI voice lifetime independently',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--rhythm-lfo']));
  assert.equal(trials.length,80);
  for(const {expected,rhythm,busyMask,writers} of trials){
    if(rhythm[0].length===3){
      assert.equal(stops(expected,30),busyMask);
      assert.equal(stops(expected,42),writers.length?busyMask&1:busyMask);
    }else{
      for(const [i,[duration]] of rhythm.entries()){
        const tick=18+3*2**(duration-1);
        const bit=1<<i;
        // FM1 only, third voice at update 30: 721 bytes already idle.
        const expired=!writers.length && i===2 && tick===30;
        assert.equal(stops(expected,tick),expired?0:busyMask&bit);
      }
    }
  }
});

test('SF2CE repeated OKI cycles keep separate lifetimes through FM1 END',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--cycles-lfo']));
  assert.equal(trials.length,64);
  // $06BD Stop masks at updates 18,21,...,87, including the FM1 END at 48.
  const controls=new Map([
    [0,'800000000000000000000000'],[1,'81111111D1117111D1111111'],
    [4,'400000000000000000000000'],[22,'681038107818381078103810'],
    [33,'C1315111D1117111D1111111'],[63,'9262E262F262E262F262E262'],
  ]);
  for(const [i,{expected,polls,rhythm}] of trials.entries()){
    assert.deepEqual(polls.map(([tick])=>tick),Array.from({length:23},(_,j)=>21+3*j));
    for(let v=0;v<4;v++){
      const events=expected.filter(([,reg,val])=>reg===0xf002 && val===129+v);
      const step=3*2**(rhythm[v][0]-1);
      const attacks=[0,6,...rhythm[v].map((_,j)=>18+j*step)];
      assert.deepEqual(events.map(([tick])=>tick),attacks.flatMap(t=>[t,t]));
    }
    if(controls.has(i)){
      const masks=Array.from({length:24},(_,j)=>stops(expected,18+3*j).toString(16));
      assert.equal(masks.join('').toUpperCase(),controls.get(i));
    }
  }
});

test('SF2CE cycles use driver updates across tempo changes and FM1 release',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  // $06BD masks at the successive attacks starting at score tick 18.
  const controls=new Map([
    [0,'C00000008000000000000000'],[17,'C1315111D1117111D1111111'],
    [34,'C1317131F1317131D1317131'],[51,'C1317131F1317131F1317131'],
    [64,'C1317131F000000001317131'],[66,'C1317131F000400001317131'],
    [77,'9262E262F240C0001262E262'],[79,'D262E262F242C0001262E262'],
  ]);
  const coverage=new Set();
  let index=0;
  for(const mode of ['--loads-lfo','--tempo-lfo','--tempo-loads-lfo']){
    const trials=JSON.parse(execFileSync(process.execPath,[probe,mode]));
    assert.equal(trials.length,64);
    for(const {expected,polls,tempoChange,writers} of trials){
      const step=tempoChange===128?6:tempoChange===192?4:3;
      const updates=Array.from({length:24},(_,j)=>18+3*j+(step-3)*Math.min(8,Math.max(0,j-8)));
      assert.deepEqual(polls.map(([u])=>u),updates.slice(1));
      if(tempoChange)coverage.add([writers.length+1,tempoChange].join('/'));
      if(controls.has(index))
        assert.equal(updates.map(t=>stops(expected,t).toString(16)).join('').toUpperCase(),controls.get(index));
      index++;
    }
  }
  assert.equal(coverage.size,16);
});

test('SF2CE TEMPO 224 carries fractional updates until the restore command',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--fraction-lfo'],{maxBuffer:2**21}));
  assert.equal(trials.length,160);
  // MAME $06BD Stop masks per attack, from tick 18 through 87.
  const masks=new Map([
    [0,'C13171305131213171317131'],[1,'C1317131F1317131F1317131'],
    [6,'C1317131F130711101317131'],[14,'C1317131F131713150111131'],
    [20,'C1317130D131213171317131'],[39,'34C4D4C4F4C4D4C4F4C4D4C4'],
  ]);
  const covered=new Set();
  for(const [index,{expected,changeTick,polls,writers}] of trials.entries()){
    covered.add([writers.length+1,changeTick].join('/'));
    const updates=[18];
    const intervals=[4,3,4,3,4,3,3,4];
    for(let tick=18;tick<87;tick+=3)
      updates.push(updates.at(-1)+(intervals[(tick-changeTick)/3] ?? 3));
    assert.deepEqual(polls.map(([update])=>update),updates.slice(1));
    if(masks.has(index))
      assert.equal(updates.map(t=>stops(expected,t).toString(16)).join('').toUpperCase(),masks.get(index));
  }
  assert.equal(covered.size,24);
});

test('SF2CE TEMPO writer shifts only the OKI starts at or after its track',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--writer-lfo'],{maxBuffer:2**21}));
  const covered=new Set();
  for(const {expected,polls,tempoChange,tempoVoice,writers} of trials){
    covered.add([writers.length+1,tempoChange,tempoVoice].join('/'));
    const update=tick=>{
      const slow=Math.min(24,Math.max(0,tick-42));
      return tick-slow+Math.ceil(slow*256/tempoChange);
    };
    assert.deepEqual(polls.map(([u])=>u),Array.from({length:23},(_,i)=>update(21+i*3)));
    if(!writers.length){
      // MAME Stop bits at each voice's own first retrigger after tick 42.
      const mask=[1,2,4,8].reduce((bits,b)=>bits|(stops(expected,update(42+3*b))&b),0);
      assert.equal(mask,[7,6,4,0][tempoVoice-1]);
    }
  }
  assert.equal(covered.size,160);
});

test('SF2CE shared TEMPO takes the last value but charges each OKI writer',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--handoff-lfo'],{maxBuffer:2**21}));
  assert.equal(trials.length,140);
  // MAME clocks at the first poll after each change, Stop mask at tick 66.
  const controls=new Map([
    [0,[2668879,4790588,4]], [1,[2668859,4790612,12]],
    [2,[2668879,4790610,4]], [3,[2668859,4790592,12]],
    [30,[2668861,4790596,12]], [31,[2668881,4790592,12]],
    [65,[2611525,4159815,8]], [100,[2668084,4789819,12]],
    [139,[2610726,4159036,8]],
  ]);
  for(const [i,{polls,expected,tempoChange}] of trials.entries()){
    const updates=tempoChange===160?[5,10,15,20,24,29,34,39]:[4,7,11,14,18,21,24,28];
    assert.deepEqual(polls.slice(8,16).map(([u])=>u-42),updates);
    assert.deepEqual(polls.slice(16).map(([u])=>u-42-updates.at(-1)),[3,6,9,12,15,18,21]);
    if(controls.has(i))
      assert.deepEqual([polls[8][1],polls[16][1],stops(expected,polls[15][0])],controls.get(i));
  }
});

test('SF2CE visits OKI1 before FM1 and later OKI writers after FM1',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--mixed-tempo-lfo'],{maxBuffer:2**21}));
  assert.equal(trials.length,96);
  // MAME clocks of the first poll after tick 48 and the next two Stop masks.
  const controls=new Map([
    [0,[3012939,0,4]], [1,[3012939,1,6]], [3,[3012939,1,7]],
    [5,[3012961,1,6]], [7,[3012939,8,3]], [13,[3012939,4,9]],
    [25,[2955589,1,7]], [49,[3012162,1,6]], [73,[2954812,1,7]],
  ]);
  for(const [i,{polls,expected,tempoVoice,fmTempo,tempoChange}] of trials.entries()){
    const [oki1,...later]=tempoVoice;
    assert.equal([oki1,fmTempo,...later].filter(Boolean).at(-1),tempoChange);
    const elapsed=tempoChange===160?[5,10,15,20,24,29,34,39]:[4,7,11,14,18,21,24,28];
    assert.deepEqual(polls.slice(10,18).map(([u])=>u-48),elapsed);
    assert.deepEqual(polls.slice(18).map(([u])=>u-48-elapsed.at(-1)),[3,6,9,12,15]);
    if(controls.has(i))
      assert.deepEqual([polls[10][1],stops(expected,polls[10][0]),stops(expected,polls[11][0])],controls.get(i));
  }
});

test('SF2CE FM writers before another note or END compete in driver visit order',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--fm-writer-lfo'],{maxBuffer:2**22}));
  assert.equal(trials.length,180);
  const order=['OKI1','FM1','FM2','OKI2','FM3','FM4','OKI3','FM5','FM6','OKI4','FM7','FM8'];
  const controls=new Map([
    [0,[3012134,0,4]], [1,[3012134,1,6]], [4,[3012134,0,6]],
    [8,[2954798,1,7]], [12,[1291804,0,0]], [13,[1291804,1,2]],
    [14,[1291804,1,3]], [25,[1234468,1,3]],
  ]);
  const pairs=new Set();
  for(const [i,{changeTick,polls,expected,fmWriter,fmTempo,tempoVoice,restoreVoice}] of trials.entries()){
    pairs.add(fmWriter+'/'+restoreVoice);
    const fmLast=order.indexOf('FM'+fmWriter)>order.indexOf('OKI'+restoreVoice);
    const tempo=fmLast?fmTempo:tempoVoice[restoreVoice-1];
    const offset=(changeTick-18)/3;
    assert.equal(polls.length,23);
    for(const [j,[u]] of polls.slice(offset).entries()){
      const ticks=3*(j+1),slow=Math.min(24,ticks);
      assert.equal(u,changeTick+Math.ceil(slow*256/tempo)+ticks-slow);
    }
    const [[u,clocks],[v]]=polls.slice(offset);
    if(controls.has(i))assert.deepEqual([clocks,stops(expected,u),stops(expected,v)],controls.get(i));
  }
  assert.equal(pairs.size,30);
});

test('SF2CE tie keeps FM1 keyed through TEMPO and all FM2–8 pairs use the later writer',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--fm-pair-lfo'],{maxBuffer:2**22}));
  assert.equal(trials.length,138);
  const pairs=new Set();
  // First MAME poll after the tempo change and the first two Stop masks.
  const controls=new Map([
    [0,[3012163,0,4]], [1,[3012163,1,6]], [8,[1291836,1,3]], [68,[1291836,1,1]],
    [69,[2954785,0,5]], [74,[2954785,1,7]], [75,[1234458,0,1]], [137,[1234458,1,1]],
  ]);
  for(const [i,t] of trials.entries()){
    const {expected,polls,changeTick,tempoChange,fmWriter,secondWriter}=t;
    if(secondWriter==='tie'){
      const keys=expected.filter(([,r,v])=>r===8 && (v&7)===0);
      const end=tempoChange===160?111:100;
      assert.deepEqual(keys,[[0,8,120],[end-1,8,0],[end,8,0]]);
      assert.equal(t.widths[5],714);
      assert.equal(t.offsets[5],46120);
    }else{
      assert.ok(secondWriter>fmWriter);
      pairs.add(fmWriter+'/'+secondWriter);
    }
    assert.equal(polls.length,23);
    const after=polls.slice((changeTick-18)/3);
    for(const [j,[u]] of after.entries()){
      const ticks=3*(j+1),slow=Math.min(24,ticks);
      assert.equal(u,changeTick+Math.ceil(slow*256/tempoChange)+ticks-slow);
    }
    const [[u,clocks],[v]]=after;
    if(controls.has(i))assert.deepEqual([clocks,stops(expected,u),stops(expected,v)],controls.get(i));
  }
  assert.equal(pairs.size,21);
});

test('SF2CE tied pitch changes preserve KC/KF steps and shift OKI Stop boundaries',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--slide-lfo'],{maxBuffer:2**22}));
  assert.equal(trials.length,72);
  // FM1 register pairs from MAME, including the repeated descending endpoint.
  const steps={
    8:{0:'4800',32:'4a0049c049804940490048c04880484048004800',128:'4a00490048004800'},
    12:{0:'4d00',32:'4a004a404a804ac04c004c404c804cc04d00',128:'4a004c004d00'},
  };
  const controls=new Map([
    [1,[3012125,3298855,4]], [7,[3012139,3298855,6]], [12,[3012149,3298877,4]],
    [24,[3012146,3298852,4]], [42,[2954793,3126837,5]], [60,[2954779,3126844,5]],
  ]);
  for(const [i,{expected,slide,polls}] of trials.entries()){
    const pitch=Buffer.from(steps[slide.target][slide.rate],'hex');
    assert.deepEqual(expected.filter(([u,r])=>u>=48 && (r===40 || r===48)),
      Array.from(pitch,(v,j)=>[48+(j>>1),j%2?48:40,v]));
    assert.ok(!expected.some(([u,r,v])=>u>=48 && u<99 && r===8 && (v&7)===0));
    assert.equal(polls.length,23);
    if(controls.has(i))
      assert.deepEqual([polls[10][1],polls[11][1],stops(expected,polls[11][0])],controls.get(i));
  }
});

test('SF2CE simultaneous TEMPO writes from three through seven FM tracks',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--fm-group-lfo'],{maxBuffer:2**22}));
  const groups=new Set();
  // First poll clocks after FM2–4, FM2–5 and FM2–8 change TEMPO in MAME.
  const clocks={160:{3:1291806,4:1291818,7:1291812},224:{3:1234470,7:1234476}};
  for(const {group,polls,tempoChange} of trials){
    groups.add(group.join(',')+'/'+tempoChange);
    assert.equal(polls.length,23);
    for(const [j,[u]] of polls.entries()){
      const ticks=3*(j+1),slow=Math.min(24,ticks);
      assert.equal(u,18+Math.ceil(slow*256/tempoChange)+ticks-slow);
    }
    const first=clocks[tempoChange][group.length];
    if(first && group.every((ch,i)=>ch===i+2))assert.equal(polls[0][1],first);
  }
  assert.equal(groups.size,198);
});

test('1941 and SF2CE retarget a tied glide from the previous destination',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_pitch_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--retarget-glide'],{maxBuffer:2**22}));
  assert.equal(trials.length,48);
  for(const {name,pitchKeys} of trials){
    assert.equal(pitchKeys.length,8);
    for(const writes of pitchKeys)assert.equal(writes.filter(([,r,v])=>r===8 && (v&120)).length,1);
    if(!name.startsWith('gates256-retarget-32-'))continue;
    // FM1 was only at $3e80 on update 8. The old destination is $4600.
    const rate=Number(name.split('-').at(-1));
    const pitch=pitchKeys[0].filter(([u,r])=>u>=8 && u<=10 && r!==8);
    assert.deepEqual(pitch.slice(0,4),[[8,40,62],[8,48,128],[9,40,rate?70:57],[9,48,0]]);
    assert.deepEqual(pitch.slice(4),rate?[[10,40,69],[10,48,rate===32?192:128]]:[]);
  }
});

test('SF2CE redirecting a tied glide shifts the OKI polls without a new key edge',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--redirect-lfo']));
  assert.equal(trials.length,24);
  // MAME relative poll clocks at ticks 51 and 54.
  const clocks={160:{8:[3012127,3298851],12:[3012134,3298847]},
    224:{8:[2954798,3126830],12:[2954784,3126847]}};
  for(const {tempoChange,slide,polls,expected,lengths,restoreVoice} of trials){
    assert.equal(polls.length,23);
    const [first,second]=clocks[tempoChange][slide.target];
    assert.equal(polls[10][1],first);
    const busy=lengths[0]>=(tempoChange===160?300:240)+restoreVoice;
    assert.equal(stops(expected,polls[10][0]),busy?1:0);
    assert.equal(polls[11][1],second+(busy?2:0));
    const redirect=polls[10][0];
    assert.deepEqual(expected.filter(([u,r])=>u===redirect && (r===40 || r===48)),
      [[redirect,40,slide.target===8?72:77],[redirect,48,0]]);
    assert.ok(!expected.some(([u,r,v])=>u>=48 && u<=redirect && r===8 && (v&7)===0));
  }
});

test('SF2CE mixed FM and OKI writers move timer service ahead of OKI3',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--mixed-group-lfo'],{maxBuffer:2**22}));
  assert.equal(trials.length,168);
  let boundaries=0;
  for(const {group,tempoVoice,polls,expected,lengths,tempoChange} of trials){
    assert.equal(polls.length,23);
    assert.equal(polls[7][0],tempoChange===160?57:46);
    if([1202,838].includes(lengths[2]))continue;
    const count=group.filter(ch=>ch<=4).length+tempoVoice.slice(0,3).filter(Boolean).length;
    const firstBusy=tempoChange===160?{5:1199,6:1198}:{5:835,6:834};
    assert.equal(stops(expected,polls[3][0])&4,lengths[2]===firstBusy[count]?4:0);
    boundaries++;
  }
  assert.equal(boundaries,48);
});

test('SF2CE OKI3 Timer A boundary changes Stop for a 714-byte phrase',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--timer-edge-lfo']));
  assert.equal(trials.length,32);
  const covered=new Set();
  for(const {expected,polls,work} of trials){
    const before=9424+work;
    covered.add(before);
    assert.equal(polls.length,23);
    assert.equal(stops(expected,30)&4,before>=13356?4:0);
  }
  assert.ok(covered.has(13355) && covered.has(13356));
});

test('CPS1 tied glide replacement after six or twelve score ticks',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_pitch_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--retarget-intervals'],{maxBuffer:2**22}));
  assert.equal(trials.length,96);
  const covered=new Set();
  for(const {early,name,pitchKeys} of trials){
    if(!name.startsWith('gates256-retarget-32-32-'))continue;
    const short=name.endsWith('-d2'), at=short?12:18;
    covered.add([early,at].join('/'));
    const pitch=pitchKeys[0].filter(([u,r])=>u>=at-1 && u<=at && r!==8);
    assert.deepEqual(pitch,[[at-1,40,short?64:65],[at-1,48,short?64:192],[at,40,70],[at,48,0]]);
  }
  assert.equal(covered.size,4);
});

test('CPS1 non-divisor glides clamp upward but only SF2CE clamps downward at the target',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_pitch_probe.mjs',import.meta.url));
  const trials=JSON.parse(execFileSync(process.execPath,[probe,'--fractional-glide']));
  assert.equal(trials.length,24);
  for(const early of [true,false]){
    const {pitchKeys}=trials.find(t=>t.early===early && t.name==='gates256-fractional-d4');
    const pair=(ch,u)=>pitchKeys[ch].filter(([at,r])=>at===u && r!==8).map(row=>row[2]);
    for(const [i,steps] of [22,11,6,3].entries()){
      assert.deepEqual(pair(i,6+steps),[0x41,0]);
      assert.deepEqual(pair(i,7+steps),[]);
      if(!early){
        assert.deepEqual(pair(i+4,6+steps),[0x3c,0]);
        assert.deepEqual(pair(i+4,7+steps),[]);
      }
    }
    assert.deepEqual(pair(4,27),[0x3c,8]);
    assert.deepEqual(pair(4,28),early?[0x3a,240]:[0x3c,0]);
    // The return starts from the previous destination even after overshoot.
    assert.deepEqual(pair(4,30),[0x3c,0]);
  }
});

test('SF2CE tied reversals align OKI starts with the idle loop and timer service',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_lfo_probe.mjs',import.meta.url));
  const trials=['--long-redirect-lfo','--rate-redirect-lfo','--fractional-redirect-lfo'].flatMap(flag=>
    JSON.parse(execFileSync(process.execPath,[probe,flag],{maxBuffer:2**22})));
  assert.equal(trials.length,384);
  const coverage=new Set();
  for(const {slide,starts,polls,tempoChange,restoreVoice,lengths,expected} of trials){
    assert.equal(starts.length,24);
    assert.equal(polls.length,23);
    coverage.add([slide.target,slide.duration,slide.rate,tempoChange,restoreVoice,lengths[0]].join('/'));
    const update=tempoChange===160?58:55;
    const offsets=starts.filter(([u])=>u===update).map(row=>row[2]);
    assert.equal(offsets.length,3);
    // OKI3 includes one extra 570-clock service on a six-tick reversal.
    assert.equal(offsets[2]-offsets[1],slide.duration===2?3059:2489);
    if(tempoChange===224 && slide.target===12 && lengths[0]===241 && [12,24,48,96].includes(slide.rate)){
      // At 241 bytes OKI1 may finish just before the update-66 status read.
      const stopRates=restoreVoice===2?[12,24,48]:slide.duration===2?[12,24]:[12,24,96];
      assert.equal(Boolean(stops(expected,66)&1),stopRates.includes(slide.rate));
    }
    if(tempoChange===160 && slide.target===8 && restoreVoice===1 && lengths[0]===300 &&
        slide.duration===3 && slide.rate!==8 && slide.rate!==32){
      // At update 58 rates through 24 are still descending.
      assert.equal(offsets[1],slide.rate<=24?5206:4524);
      const measured={12:3585569,16:3585569,24:3585601,48:3585593,64:3585583,96:3585563};
      assert.equal(new Map(polls).get(63),measured[slide.rate]);
    }
    if(tempoChange===160 && slide.target===8 && slide.rate===32 && restoreVoice===1){
      assert.equal(new Map(polls).get(58),lengths[0]===300?3298882:3298842);
      if(lengths[0]===300)assert.equal(offsets[1],slide.duration===2?11763:4524);
    }
  }
  assert.equal(coverage.size,384);
});

test('Tempo changes on both loop passes preserve gate boundaries and per-track END timing',()=>{
  const probe=fileURLToPath(new URL('../../scripts/cps1_pitch_probe.mjs',import.meta.url));
  for(const stagger of [false,true]){
    const trials=JSON.parse(execFileSync(process.execPath,[probe,stagger?'--loop-end':'--loop-tempo'],{maxBuffer:2**22}));
    assert.equal(trials.length,48);
    for(const {name,early,endUpdates,tempoWrites,bus,expected} of trials){
      const conductor=name.includes('FM1')?0:7;
      const tied=name.endsWith('-tie');
      assert.equal(tempoWrites.length,12);
      assert.equal(new Set(endUpdates).size,stagger?2:1);
      assert.equal(endUpdates[conductor],Math.max(...endUpdates));
      for(const [ch,end] of endUpdates.entries()){
        const reset=bus.filter(([u,r,v])=>u===end && r===8 && (v&7)===ch);
        const keys=expected[ch].filter(([u])=>u===end).map(([,v])=>v);
        if(early)keys.push(120+ch,ch);
        assert.deepEqual(reset.map(([, ,v])=>v),keys);
      }
      if(!name.startsWith('gates256-160-loop-FM1'))continue;
      assert.deepEqual(tempoWrites.slice(-4),[[3,160],[13,256],[25,160],[35,256]]);
      assert.equal(endUpdates[0],stagger?50:44);
      // FM8 gate 0 releases after one update. FM7 gate 255 spans the tempo change.
      assert.deepEqual(expected[7].map(([u])=>u),tied?[0,1,16,17,22,23,38]:[0,1,16,17,22,23,38,39]);
      assert.deepEqual(expected[6].map(([u])=>u),tied?[0,15,16,16,21,22,22,37,38,38]:[0,15,16,16,21,22,22,37,38,38,43,44]);
    }
  }
});
