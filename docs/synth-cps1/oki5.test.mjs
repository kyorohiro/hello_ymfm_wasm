// SPDX-License-Identifier: BSD-3-Clause
import {demoFmBank} from './sequencer/fm-audition.js';
import {waitPassClocks5} from './sequencer/timer5.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {assembleSong} from './sequencer/assembler.js';
import {createSequenceApi} from './sequencer/code-api.js';
import {exportTrace} from './sequencer/export.js';
import {OkiPoll5,createOkiAuditionRom} from './sequencer/oki-audition.js';
import {scoreWrites} from '../../scripts/compare_cps1_sequence.mjs';

const source='TRACK OKI1\nTEMPO 256\nVOL 8\nNOTE 12, 1\nNOTE 12, 1\nEND\nTRACK OKI2\nVOL 7\nNOTE 12, 1\nEND';
const expected=[[88,139],[89,16],[177,139],[177,33],[2208,8],[2296,139],[2296,16]];

test('5.x scans one slot per command, including missing acknowledgement and an overwritten request',()=>{
  const poll=new OkiPoll5();
  poll.request(2,[129,64]);
  poll.request(0,[130,16]);
  poll.request(0,[131,17]);
  const send=busy=>poll.scan(busy)?.commands;
  assert.deepEqual(send(0),[131,17]);
  assert.deepEqual(send(0),[8]);
  assert.deepEqual(send(1),[8]);
  assert.deepEqual(send(0),[131,17]);
  assert.deepEqual(send(1),[129,64]);
  assert.equal(send(5),undefined);
  assert.equal(send(0),undefined);
  assert.ok(poll.slots.every(slot=>!slot));
});

for(const version of ['5.00','5.02']){
  const options={version,okiMode:'driver',base:0x4000};
  test(version+' export and CLI replay agree on staggered starts and busy retrigger',async()=>{
    const rom=createOkiAuditionRom();
    const {trace}=await exportTrace(assembleSong(source,options),options,rom,4,7,4);
    assert.deepEqual(trace.writes.map(w=>[w.sample,w.value]),expected);
    assert.deepEqual(scoreWrites(source,{...options,ticks:4}).writes,trace.writes);
  });

  test(version+' Code queues the selected slot, keeps incoming tie over REST and uses master on next NOTE',async()=>{
    const batches=[];
    const {sequence}=createSequenceApi({prepare(){},stop(){},write:(...args)=>batches.push([args[1],args[10]])});
    const song=sequence.create('TRACK OKI4\nVOL 8\nTOGGLE_TIE\nNOTE 1, 1\nREST 1\nTOGGLE_TIE\nNOTE 12, 1\nMASTER_VOL 64\nNOTE 12, 1\nEND',options);
    for(let n=0;n<10;n++)await song.step();
    assert.deepEqual(batches,[[[128,128],[3]],[[139,132],[3]]]);
    assert.deepEqual(song.getTrace().map(e=>e.mnemonic),['NOTE','NOTE skipped · tie','NOTE']);
    song.stop();
  });
}

test('5.x worklet polls the actual chip, preserves pause and cancels on epoch change',async t=>{
  let Processor;
  Object.assign(globalThis,{sampleRate:44100,currentFrame:0,
    AudioWorkletProcessor:class {constructor(){this.port={postMessage(){}};}},
    registerProcessor(name,ctor){if(name==='cps1-oki')Processor=ctor;}
  });
  t.after(()=>{for(const key of ['sampleRate','currentFrame','AudioWorkletProcessor','registerProcessor'])delete globalThis[key];});
  await import('./oki-worklet.js');
  for(const version of ['5.00','5.02']){
    const processor=new Processor();
    const post=data=>processor.port.onmessage({data});
    const run=frames=>processor.process([],[[new Float32Array(frames),new Float32Array(frames)]]);
    const api=createSequenceApi({
      prepare:rom=>post({rom,epoch:1}),
      write:(_fm,commands,...args)=>post({commands,requests5:args[8]}),
      effect5:effect5=>post({commands:[],effect5}),
      stop:()=>post({commands:[120],epoch:2})
    });
    processor.port.postMessage=({ticket,local})=>api.reportOki(ticket,0,local);
    const song=api.sequence.create(source,{version,okiMode:'driver'});
    await song.step();
    run(300);
    assert.equal(processor.chip.readStatus()&3,3);
    assert.throws(()=>song.effect(1,1,{priority:256}),RangeError);
    assert.throws(()=>song.stopEffects(5),RangeError);
    song.effect(1,1,{priority:6,loop:true,attenuation:2});
    run(300);
    song.effect(1,2,{priority:5});
    assert.deepEqual(song.getState().effects5,[{voice:1,phrase:1,priority:6,loop:true,attenuation:2}]);
    assert.equal(processor.chip.voices[0].sample,1);
    post({auditionPaused:true});
    const cursor=processor.chip.voices[0].cursor;
    run(256);
    assert.equal(processor.chip.voices[0].cursor,cursor);
    post({auditionPaused:false});
    song.effect(3,1,{loop:true});
    run(300);
    song.stopEffects(1);
    assert.equal(processor.chip.readStatus()&7,6);
    assert.equal(song.getState().effects5[0].voice,3);
    for(let i=0;i<3;i++)await song.step();
    run(300);
    assert.equal(processor.chip.voices[0].sample,11);
    assert.equal(processor.chip.readStatus()&7,7);
    post({endSequence:true,commands:[]});
    assert.equal(processor.chip.readStatus()&7,3);
    assert.deepEqual(song.getState().effects5,[]);
    song.effect(4,1);
    run(44100);
    assert.deepEqual(song.getState().effects5,[]);
    song.stop();
    assert.equal(processor.chip.readStatus()&15,0);
  }
  for(const action of ['pause','reset','stop']){
    const p=new Processor();
    const send=data=>p.port.onmessage({data});
    const run=n=>p.process([],[[new Float32Array(n),new Float32Array(n)]]);
    send({epoch:1,rom:createOkiAuditionRom()});
    send({effect5:{record:[128,11,16,6]},commands:[]});
    run(88);
    assert.equal(p.chip.pending,11);
    assert.equal(p.chip.readStatus()&15,0);
    if(action==='pause'){
      send({auditionPaused:true});
      run(128);
      assert.equal(p.chip.pending,11);
      send({auditionPaused:false});
    }else if(action==='reset')send({epoch:2,commands:[120]});
    else send({effect5:{target:1},commands:[]});
    run(1);
    assert.equal(p.chip.pending,-1);
    assert.equal(p.chip.readStatus()&15,action==='pause'?1:0);
  }
  const audio=new Processor(),writes=[];
  const send=data=>audio.port.onmessage({data});
  const render=n=>audio.process([],[[new Float32Array(n),new Float32Array(n)]]);
  const command=audio.chip.command.bind(audio.chip);
  audio.chip.command=value=>{writes.push([audio.renderedFrames,value]);return command(value);};
  send({epoch:1,rom:createOkiAuditionRom()});
  send({requests5:[0,1],commands:[139,16,139,33]});
  render(50);
  send({auditionPaused:true});
  render(256);
  assert.equal(writes.length,0);
  send({auditionPaused:false});
  render(2069); // 2119 unpaused frames, IRQ 24 before the retrigger.
  send({requests5:[0],commands:[139,16]});
  render(256);
  assert.deepEqual(writes,expected);
  send({requests5:[3],commands:[139,128]});
  send({epoch:2,commands:[0x78]});
  render(256);
  assert.deepEqual(writes,[...expected,[2375,0x78]]);
});

for(let i=0;i<4;i++)test('5.x OKI'+(i+1)+' direct effects retain priority until track update',()=>{
  const p=new OkiPoll5(),busy=1<<i,voice=busy<<4;
  const effect=(id,priority,flags=128)=>p.requestEffect([flags,id,voice|2,priority]);
  const music=()=>p.request(i,[139,voice]);
  const scan=bits=>p.scan(bits)?.commands;
  music();
  assert.deepEqual(scan(0),[139,voice]);
  assert.equal(effect(1,128),true);
  assert.deepEqual(scan(busy),[busy<<3]);
  p.updateTracks();
  assert.equal(music(),false);
  assert.deepEqual(scan(0),[129,voice|2]);
  assert.equal(effect(2,127),false);
  assert.equal(scan(busy),undefined);
  assert.equal(effect(3,128),true);
  assert.deepEqual(scan(busy),[busy<<3]);
  assert.deepEqual(scan(0),[131,voice|2]);
  assert.equal(effect(4,255),true);
  assert.deepEqual(scan(busy),[busy<<3]);
  assert.deepEqual(scan(0),[132,voice|2]);
  scan(busy);
  scan(0);
  assert.equal(effect(5,0),false);
  p.updateTracks();
  assert.equal(music(),true);
  assert.deepEqual(scan(0),[139,voice]);
  assert.equal(effect(6,0,129),true);
  assert.deepEqual(scan(busy),[busy<<3]);
  assert.deepEqual(scan(0),[134,voice|2]);
  scan(busy);
  scan(0);
  p.updateTracks();
  assert.equal(music(),false);
  assert.deepEqual(scan(0),[134,voice|2]);
  assert.equal(effect(7,1),true);
  assert.deepEqual(scan(busy),[busy<<3]);
  assert.deepEqual(scan(0),[135,voice|2]);
  scan(busy);
  scan(0);
  p.updateTracks();
  assert.equal(music(),true);
});

test('5.x effect leaves other slots available and rejects ambiguous records',()=>{
  const poll=new OkiPoll5();
  for(const bad of [[],[0,1,16,1],[128,1,48,1],[128,1,16,256]])
    assert.throws(()=>poll.requestEffect(bad),RangeError);
  poll.requestEffect(Uint8Array.of(128,1,32,0));
  assert.equal(poll.request(0,[139,16]),true);
  assert.equal(poll.request(1,[139,32]),false);
  assert.deepEqual(poll.scan(0).commands,[139,16]);
  assert.deepEqual(poll.scan(1).commands,[129,32]);
});

for(const version of ['5.00','5.02','4.25'])test(version+' trace rate and long rests use the selected clock',async()=>{
  const options={version,base:0x4000,fmInstrumentTable:demoFmBank(version)};
  const score=['TRACK FM1','TEMPO 256','INSTR 1','VOL 96','NOTE 13, 1',...Array(100).fill('REST 1'),'NOTE 14, 1','END'].join('\n');
  const {trace}=await exportTrace(assembleSong(score,options),options,createOkiAuditionRom(),1,1,310);
  const hz=version==='4.25'?62.5:3579545/57344;
  assert.ok(Math.abs(trace.timerHz-hz)<1e-10);
  const attacks=trace.writes.filter(w=>w.register===8 && (w.value&120));
  assert.deepEqual(attacks.map(w=>w.sample),[0,Math.round(303*44100/hz)]);
});

test('5.x select and start keep the 26-clock offset without shifting the next poll',()=>{
  for(const rate of [44100,48000,96000,3579545]){
    const poll=new OkiPoll5();
    const period=7168*rate/3579545;
    poll.request(0,[129,16],null,0,rate);
    poll.request(1,[130,32],null,0,rate);
    const writes=[];
    for(let n=1;n<=2;n++){
      const busy=n===1?0:1;
      const at=Math.round(poll.nextBus);
      assert.equal(poll.service(rate,busy,v=>writes.push([at,v])),true);
      poll.next+=period;
      const start=Math.round(poll.nextBus);
      assert.equal(poll.service(rate,busy,v=>writes.push([start,v])),false);
      assert.equal(Math.round(poll.nextBus),Math.round((n+1)*period));
    }
    assert.deepEqual(writes,[[7168,129],[7194,16],[14336,130],[14362,32]]
      .map(([cycles,value])=>[Math.round(cycles*rate/3579545),value]));
  }
});

for(const [version,measured] of [['5.00',[13202,39052,73426]],['5.02',[13261,39357,74027]]]){
  test(version+' FM startup delays OKI1 in Code, CLI and export',async()=>{
    const options={version,base:0x4000,okiMode:'driver',fmInstrumentTable:demoFmBank(version)};
    for(const [i,n] of [1,4,8].entries()){
      const text=Array.from({length:n},(_,ch)=>'TRACK FM'+(ch+1)+'\nINSTR 0\nVOL 96\nNOTE 13, 1\nEND\n').join('')+'TRACK OKI1\nVOL 8\nNOTE 2, 1\nEND';
      const {trace}=await exportTrace(assembleSong(text,options),options,createOkiAuditionRom(),1,1,4);
      assert.deepEqual(scoreWrites(text,{...options,ticks:4}).writes,trace.writes);
      const pair=trace.writes.filter(w=>w.chip==='MSM6295').slice(0,2);
      let clocks;
      const api=createSequenceApi({prepare(){},stop(){},write:(...args)=>{if(args[10])clocks=args[11]?.clocks;}});
      const song=api.sequence.create(text,options);
      await song.step();
      song.stop();
      assert.ok(Math.abs(clocks-measured[i])<716,String(clocks));
      assert.deepEqual(pair.map(w=>w.sample),[clocks,clocks+26].map(c=>Math.round(c*44100/3579545)));
    }
  });
}

test('5.x delayed select resumes on the next IRQ after the start byte',()=>{
  const poll=new OkiPoll5();
  poll.request(0,[129,16],null,100,3579545,{clocks:14330,count:1,retrigger:false});
  assert.equal(poll.next,14430);
  poll.service(3579545,0,()=>{});
  assert.equal(poll.nextBus,14456);
  assert.equal(Math.round(poll.nextPoll(3579545)),100+3*7168);
});

test('5.x unsupported startup shapes retain ordinary polling',async()=>{
  const options={version:'5.02',base:0x4000,okiMode:'driver',fmInstrumentTable:demoFmBank('5.02')};
  for(const track of ['TRACK FM2\nNOTE 13, 1','TRACK FM1\nTOGGLE_TIE\nNOTE 13, 1']){
    const text=track+'\nEND\nTRACK OKI1\nVOL 8\nNOTE 2, 1\nEND';
    const {trace}=await exportTrace(assembleSong(text,options),options,createOkiAuditionRom(),1,1,4);
    assert.equal(trace.writes.find(w=>w.chip==='MSM6295').sample,88);
  }
});

for(const [version,select,stop] of [['5.00',26593,26086],['5.02',26809,26273]]){
  test(version+' four acknowledged BGM voices stop and restart in slot order under FM load',async()=>{
    const text=Array.from({length:4},(_,i)=>
      'TRACK FM'+(i+1)+'\nTEMPO 256\nNOTE 13, 1\nNOTE 13, 1\nEND\n'+
      'TRACK OKI'+(i+1)+'\nVOL 8\nNOTE 2, 1\nNOTE 3, 1\nEND').join('\n');
    const options={version,base:0x4000,okiMode:'driver',fmInstrumentTable:demoFmBank(version)};
    const rom=createOkiAuditionRom();
    for(let i=1;i<=2;i++)rom.copyWithin(i*8,0,8);
    const {trace}=await exportTrace(assembleSong(text,options),options,rom,1,1,6);
    assert.deepEqual(scoreWrites(text,{...options,ticks:6,sampleBank:rom}).writes,trace.writes);
    const bus=trace.writes.filter(w=>w.chip==='MSM6295');
    assert.deepEqual(bus.map(w=>w.value),[129,16,129,32,129,64,129,128,
      8,130,16,16,130,32,32,130,64,64,130,128]);
    const samples=clocks=>Math.round(clocks*44100/3579545);
    assert.ok(Math.abs(bus[0].sample-samples(select))<=9);
    assert.ok(Math.abs(bus[8].sample-samples(24*7168+stop))<=9);
  });
}

test('retrigger delay leaves an unacknowledged start or unrelated slot on its original clock',()=>{
  for(const phases of [[2],[3,3]]){
    const poll=new OkiPoll5();
    poll.next=123;
    phases.forEach((phase,i)=>poll.slots[i]={phase});
    poll.request(0,[129,16],null,100,44100,{clocks:38000,count:1,retrigger:true});
    assert.equal(poll.next,123);
  }
});

for(const [version,select,restart] of [['5.00',81058,80241],['5.02',81776,80959]]){
  test(version+' seven FM reloads leave a wait update before the second OKI poll',async()=>{
    const fm='TEMPO 256\nINSTR 0\nVOL 96\nNOTE 13, 1\nINSTR 0\nVOL 96\nNOTE 13, 1\nEND';
    const text=[...Array.from({length:7},(_,i)=>'TRACK FM'+(i+1)+'\n'+fm),
      ...Array.from({length:4},(_,i)=>'TRACK OKI'+(i+1)+'\nVOL 8\nNOTE 2, 1\nNOTE 3, 1\nEND')].join('\n');
    const options={version,base:0x4000,okiMode:'driver',fmInstrumentTable:demoFmBank(version)};
    const rom=createOkiAuditionRom();
    for(let i=1;i<=2;i++)rom.copyWithin(i*8,0,8);
    const {trace}=await exportTrace(assembleSong(text,options),options,rom,1,1,6);
    assert.deepEqual(scoreWrites(text,{...options,ticks:6,sampleBank:rom}).writes,trace.writes);
    const bus=trace.writes.filter(w=>w.chip==='MSM6295');
    assert.equal(bus.length,20);
    const samples=clocks=>Math.round(clocks*44100/3579545);
    assert.ok(Math.abs(bus[2].sample-samples(select))<=9);
    assert.ok(Math.abs(bus[9].sample-samples(24*7168+restart))<=9);
    assert.equal(bus[4].sample,samples(12*7168));
  });
}

test('5.x wait pass cost accounts for opposite IRQ phases with identical notes',()=>{
  // MAME clocks from interrupt increment to poll acknowledgement, with
  // the track pass before or after that acknowledgement respectively.
  for(const [version,fm,oki,first,last] of [
    ['5.00',7,4,9114,204], ['5.00',8,2,9044,190],
    ['5.02',8,2,9165,259], ['5.02',8,4,9891,259]
  ]){
    const error=Math.abs(first-last-waitPassClocks5(fm,oki));
    assert.ok(error<=716,version+' wait cost error: '+error);
  }
});
