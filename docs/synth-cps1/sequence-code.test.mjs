// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSequenceApi} from './sequencer/code-api.js';
import {demoFm425} from './sequencer/fm-audition.js';
import {createKit} from './kit.js';

const source = readFileSync(new URL('./sequencer/duet.seq',import.meta.url),'utf8');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const until=async predicate=>{
  for(let i=0;i<200 && !predicate();i++) await wait(10);
  assert.ok(predicate());
};

function fixture() {
  const calls = [];
  const {sequence} = createSequenceApi({
    read(path,kind) {
      if (kind === 'sequence' && path === '/sequences/duet.seq') return source;
      if (kind === 'bank' && path === '/banks/kit.rom') return createKit();
      throw Error('Unknown file');
    },
    prepare:()=>calls.push('prepare'), write:(writes,commands,ticket,loops)=>calls.push({writes,commands,loops}),
    pause:paused=>calls.push(paused), stop:()=>calls.push('stop'), error:assert.fail
  });
  return {sequence,calls};
}

test('track builder, binary snapshot, Files and rewind give identical FM + OKI traces',async()=>{
  const {sequence,calls}=fixture();
  const tracks={FM1:[['INSTR',0],['GATE',255],['phrase:'],['NOTE',13,1],['LOOP',0,1,'phrase'],['END']],
    OKI1:[['REST',1],['INSTR',1],['NOTE',12,1],['END']]};
  const bytes=sequence.build(tracks);
  assert.deepEqual(bytes,sequence.build(source));
  const binary=await sequence.load(bytes);
  bytes.fill(0);
  const file=await sequence.load('/sequences/duet.seq');
  const render=async song=>{
    for(let i=0;i<10 && !song.getState().ended;i++) await song.step();
    assert.equal(song.getState().status,'ended');
    assert.equal(await song.step(),null);
    return song.getTrace();
  };
  const expected=await render(file);
  assert.deepEqual(expected.find(g=>g.slot==='OKI1').commands,[0x8b,0x11]);
  assert.ok(expected.some(g=>g.mnemonic==='Gate end'));
  assert.deepEqual(calls.filter(c=>c.writes).flatMap(c=>c.writes),expected.flatMap(g=>g.writes));
  assert.deepEqual(await render(binary),expected);
  binary.reset();
  assert.deepEqual(binary.getTrace(),[]);
  assert.equal(binary.getState().tick,null);
  assert.deepEqual(await render(binary),expected);
});

test('pause, frozen step, resume, ownership and stop',async()=>{
  const {sequence,calls}=fixture();
  const song=sequence.create(source);
  await song.play();
  song.pause();
  await song.step();
  assert.equal(song.getState().tick,1);
  assert.equal(song.getState().status,'paused');
  song.resume();
  assert.deepEqual(calls.slice(-2),[true,false]);
  const other=sequence.create(source);
  await other.step();
  assert.equal(song.getState().status,'stopped');
  song.stop();
  assert.notEqual(calls.at(-1),'stop');
  other.stop();
  assert.equal(calls.at(-1),'stop');
});

test('sample bank, explicit OKI voice, attenuation and instrument tables',async()=>{
  const {sequence}=fixture();
  const song=await sequence.load('/sequences/duet.seq',{sampleBank:'/banks/kit.rom',
    fmInstrumentTable:demoFm425,okiInstrumentTable:Uint8Array.of(128,1,0,0,128,2,0,0),voice:4,attenuation:3});
  for(let i=0;i<=3;i++) await song.step();
  assert.deepEqual(song.getTrace().find(g=>g.slot==="OKI1").commands,[0x82,0x83]);
  assert.throws(()=>sequence.create(source,{voice:5}),RangeError);
  await assert.rejects(sequence.load('/missing.seq'),/Unknown file/);
  await assert.rejects(sequence.load(new Uint8Array(1)),/header/);
  song.stop();
});

test('stop during audio startup cancels the pending tick',async()=>{
  let resolve;
  const {sequence}=createSequenceApi({
    prepare:()=>new Promise(done=>{resolve=done;}), stop(){}, write:()=>assert.fail('Late write')
  });
  const song=sequence.create(source);
  const start=song.play();
  song.stop();
  resolve();
  await assert.rejects(start,/cancelled/);
  assert.equal(song.getState().tick,null);
  assert.deepEqual(song.getTrace(),[]);
});

test('revision, address mapping and a missing FM patch are honored',async()=>{
  const {sequence}=fixture();
  for(const version of ['2.00','3.50','4.25','5.00','5.02']){
    const options={version,base:0x2000};
    const song=sequence.create(sequence.build('TRACK FM2\nINSTR 99\nNOTE 13, 1\nEND',options),options);
    const first=await song.step();
    assert.equal(first.instructions[0].pc,0x2019);
    assert.deepEqual(song.getTrace(),[]);
    song.stop();
  }
});

test('instruction stepping reproduces all duet writes, including gate expiry on skipped ticks',async()=>{
  const {sequence}=fixture();
  const song=sequence.create(source);
  while(!song.getState().ended) await song.step();
  const expected=song.getTrace(), final=song.getState();
  song.reset();
  const steps=[];
  while(!song.getState().ended){
    const frame=await song.stepInstruction();
    assert.equal(frame.instructions.length,1);
    steps.push([frame.tick,frame.instructions[0].mnemonic,frame.tickComplete]);
  }
  assert.deepEqual(steps.slice(0,5),[[0,'REST',false],[0,'INSTR',false],[0,'GATE',false],[0,'NOTE',true],[3,'INSTR',false]]);
  assert.deepEqual(song.getTrace(),expected);
  assert.deepEqual(song.getState(),final);
  assert.equal(await song.stepInstruction(),null);
});

test('Gate writes between ticks survive pause, resume and both kinds of stepping',async()=>{
  const {sequence,calls}=fixture();
  const song=sequence.create(`TRACK FM1
TEMPO 64
INSTR 0
OCTAVE 3
GATE 86
NOTE 13, 1
PORTAMENTO 16
NOTE 15, 1
END`);
  while (await song.step()) {}
  const expected=song.getTrace();
  assert.deepEqual(expected.filter(g=>g.mnemonic==='Gate end').map(g=>g.timeMs),
    [64,80,96,112,128,256,272,288,304,320]);
  assert.ok(expected.some(g=>g.mnemonic==='Glide'));
  song.reset();
  while (await song.stepInstruction()) {}
  assert.deepEqual(song.getTrace(),expected);
  song.reset();
  await song.play();
  await until(()=>song.getTrace().some(g=>g.mnemonic==='Gate end'));
  song.pause();
  const count=calls.length;
  await wait(50);
  assert.equal(calls.length,count);
  song.resume();
  await until(()=>song.getState().status==='ended');
  assert.deepEqual(song.getTrace(),expected);
});

// FM8 writes TEMPO on ticks 3 and 9 while FM1 holds its first note.
// Update numbers come from the FM1 wait stores in both Z80 programs.
for (const version of ['2.00','4.25']) {
  test(version+' TEMPO clears fractional phase during FM playback',async()=>{
    const {sequence}=fixture();
    for (const [from,to,updates] of [
      [64,256,[0,8,9,10,11,12,30,34,35,36,37,38]],
      [256,64,[0,2,3,30,31,32]],
      [192,320,[0,3,4,13,15,16]],
      [320,192,[0,2,3,14,15]],
      [128,512,[0,4,5,6,15,17,18,19]],
      [512,128,[0,1,2,14,15]],
      [320,320,[0,2,3,11,12]]
    ]) {
      const song=sequence.create(`TRACK FM1
TEMPO ${from}
INSTR 0
OCTAVE 3
GATE 63
NOTE 13, 3
NOTE 15, 2
REST 1
END
TRACK FM8
TEMPO ${from}
REST 1
TEMPO ${to}
REST 2
TEMPO ${from}
REST 3
END`,{version});
      while (await song.step()) {}
      const trace=song.getTrace();
      const keys=trace.filter(g=>g.slot==='FM1' && g.writes.some(w=>w.register===8));
      if(version==='2.00'){
        const reset=keys.pop();
        assert.equal(reset.mnemonic,'END');
        assert.equal(reset.writes.length,22);
        assert.deepEqual(reset.writes.slice(-2).map(w=>w.value),[120,0]);
      }
      assert.deepEqual(keys.map(g=>g.timeMs/16),updates,from+' → '+to);
      song.reset();
      while (await song.stepInstruction()) {}
      assert.deepEqual(song.getTrace(),trace);
    }
  });
}

for(const version of ['2.00','4.25']){
  test(version+' a simultaneous retrigger releases each FM slot immediately before its own attack',async()=>{
    const {sequence}=fixture();
    const source=['FM2','OKI1','FM1'].map(slot=>[
      'TRACK '+slot,'TEMPO 256','INSTR '+(slot==='OKI1'?1:0),'GATE 192',
      'REST 1','NOTE 13, 1','NOTE 14, 1','REST 1','END'
    ].join('\n')).join('\n');
    const song=sequence.create(source,{version});
    while(await song.step()) {}
    const trace=song.getTrace();
    const fm=['FM1 Gate end','FM1 NOTE','FM2 Gate end','FM2 NOTE'];
    assert.deepEqual(trace.filter(g=>g.timeMs===96).map(g=>g.slot+' '+g.mnemonic),
      version==='4.25'?['OKI1 NOTE',...fm]:[...fm,'OKI1 NOTE']);
    song.reset();
    while(await song.stepInstruction()) {}
    assert.deepEqual(song.getTrace(),trace);
    song.reset();
    while(song.getState().tick!==6) await song.stepInstruction();
    const first=version==='4.25'?['OKI1 NOTE']:fm.slice(0,2);
    assert.deepEqual(song.getTrace().filter(g=>g.timeMs===96).map(g=>g.slot+' '+g.mnemonic),first);
    while(await song.step()) {}
    assert.deepEqual(song.getTrace(),trace);
  });
}

test('4.25 OKI stops use the ownership snapshot without issuing a write',()=>{
  const {sequence,calls}=fixture();
  const {okiStop425}=sequence;
  for (let mask=0;mask<16;mask++) {
    const fx=okiStop425(0xf2,mask), bgm=okiStop425(0xf7,mask);
    assert.equal(fx,mask ? mask*8 : null);
    assert.equal(bgm,mask===15 ? null : (15-mask)*8);
  }
  // V1 ended while V2 loops. Before ownership clears, $F2 still includes V1.
  assert.equal(okiStop425(0xf2,3),0x18);
  assert.equal(okiStop425(0xf2,2),0x10);
  for (const mask of [-1,16,1.5,'3',NaN]) assert.throws(()=>okiStop425(0xf7,mask),RangeError);
  assert.throws(()=>okiStop425(0xf1,3),RangeError);
  assert.deepEqual(calls,[]);
});

test('4.25 driver mode shares OKI3 with effects and ignores stale end reports',async()=>{
  const batches=[];
  const api=createSequenceApi({prepare(){},stop(){},write:(_,commands,ticket)=>batches.push({commands,ticket})});
  const song=api.sequence.create({OKI3:[['REST',1],['INSTR',1],['NOTE',12,1],['NOTE',12,1],['END']]},{okiMode:'driver'});
  assert.throws(()=>api.sequence.create(source,{version:'5.00',okiMode:'invalid'}),/driver mode/);
  assert.throws(()=>song.effect(3,11),/Start/);
  await song.step();
  assert.throws(()=>song.effect(3,127),/Empty/);
  assert.ok(song.effect(3,11,{loop:true}));
  assert.ok(song.effect(3,11,{priority:2}));
  api.reportOki(batches[0].ticket,0);
  assert.equal(batches.length,2);
  api.reportOki(batches[1].ticket,0);
  assert.deepEqual(batches.map(b=>b.commands),[[0x8b,0x41,0x8b,0x41],[0x20,0x8b,0x41,0x8b,0x41],[0x8b,0x41,0x8b,0x41]]);
  for(let i=1;i<=3;i++) await song.step();
  assert.match(song.getTrace().at(-1).mnemonic,/skipped/);
  assert.equal(song.getState().oki.effectMask,4);
  song.stopEffects();
  assert.deepEqual(batches.at(-1).commands,[0x20]);
  assert.equal(song.getState().oki.effectMask,0);
  for(let i=4;i<=6;i++) await song.step();
  assert.deepEqual(batches.at(-1).commands,[0x8b,0x40,0x8b,0x40]);
  song.stop();
  api.reportOki(batches.at(-1).ticket,4);
  assert.equal(song.getState().oki.busyMask,0);
});

test('driver snapshots busy once across instructions and retries between FM slots',async()=>{
  const batches=[];
  const api=createSequenceApi({prepare(){},stop(){},write:(_,commands,ticket)=>{
    if (commands.length) batches.push({commands,ticket});
  }});
  const fm=[['INSTR',0],['NOTE',13,1],['END']];
  const tracks={OKI1:[['INSTR',1],['NOTE',12,1],['NOTE',12,1],['END']],FM1:fm,FM2:fm};
  const song=api.sequence.create(tracks,{okiMode:'driver'});
  await song.step();
  const first=song.getTrace().map(g=>g.slot+' '+g.mnemonic);
  assert.deepEqual(first,['OKI1 NOTE','FM1 INSTR','FM1 NOTE','OKI1 OKI retry','FM2 INSTR','FM2 NOTE']);
  const split=api.sequence.create(tracks,{okiMode:'driver'});
  for(let i=0;i<6;i++) await split.stepInstruction();
  assert.deepEqual(split.getTrace(),song.getTrace());

  const boundary=api.sequence.create({OKI1:[['INSTR',1],['NOTE',12,1],['INSTR',1],['NOTE',12,1],['END']]},
    {okiMode:'driver'});
  await boundary.step();
  const ticket=batches.at(-1).ticket;
  await boundary.stepInstruction();
  api.reportOki(ticket,0);
  assert.equal(boundary.getState().oki.busyMask,0);
  assert.equal(boundary.getState().oki.savedBusyMask,1);
  await boundary.stepInstruction();
  assert.deepEqual(batches.at(-1).commands,[8,0x8b,0x10,0x8b,0x10]);
});

test('4.25 master level reaches later OKI slots before earlier ones, reset clears it',async()=>{
  const {sequence}=fixture();
  const notes=[['INSTR',1],['NOTE',12,1],['NOTE',12,1],['END']];
  const tracks={OKI1:notes,FM4:[['MASTER_VOL',31],['REST',1],['END']],OKI3:notes};
  const song=sequence.create(tracks,{okiMode:'driver',attenuation:6});
  for(let pass=0;pass<2;pass++){
    for(let i=0;i<=3;i++) await song.step();
    const attacks=song.getTrace().filter(g=>g.mnemonic==='NOTE' && g.commands.length);
    assert.deepEqual(attacks.map(g=>g.commands.at(-1)),[0x10,0x48,0x18,0x48]);
    song.reset();
  }
  const manual=sequence.create(tracks,{voice:2,attenuation:6});
  await manual.step();
  assert.deepEqual(manual.getTrace().filter(g=>g.commands.length).map(g=>g.commands),[[139,38],[139,38]]);
});

test('4.25 out-of-range VOL leaves the sounding sample alone until a valid note',async()=>{
  const {sequence,calls}=fixture();
  const song=sequence.create({OKI1:[['INSTR',1],['VOL',0],['NOTE',12,1],['VOL',9],['NOTE',12,1],
    ['VOL',7],['NOTE',12,1],['END']]},{okiMode:'driver'});
  for(let i=0;i<=6;i++) await song.step();
  assert.deepEqual(calls.filter(c=>c.commands).map(c=>c.commands),
    [[139,24,139,24],[8,139,17,139,17]]);
  assert.equal(song.getTrace().filter(g=>g.mnemonic==='NOTE skipped · volume').length,1);
});

test('1941 driver slots defer each phrase by one update and preserve the full VOL byte',async()=>{
  const {sequence,calls}=fixture();
  const tracks={OKI1:[['INSTR',1],['VOL',9],['NOTE',13,1],['END']],
    OKI3:[['INSTR',2],['VOL',3],['NOTE',13,1],['END']]};
  const options={version:'2.00',okiMode:'driver',voice:4,attenuation:7};
  const song=sequence.create(tracks,options);
  const first=await song.step();
  assert.equal(first.instructions.find(i=>i.slot==='OKI1' && i.okiStop).okiTrigger,255);
  assert.deepEqual(calls.at(-1).commands,[8,32]);
  assert.throws(()=>song.fade(0xf9,1),/4.25/);
  await song.step();
  assert.deepEqual(calls.at(-1).commands,[129,255,130,69]);
  assert.deepEqual(song.getTrace().map(g=>g.timeMs),[0,0,16,16]);
  const expected=song.getTrace();
  song.reset();
  for(let i=0;i<7;i++) await song.stepInstruction();
  assert.deepEqual(song.getTrace(),expected);
  song.reset();
  await song.step();
  song.stop();
  await song.step();
  assert.deepEqual(calls.at(-1).commands,[8,32]);
  const manual=sequence.create(tracks,{...options,okiMode:'manual'});
  await manual.step();
  assert.deepEqual(calls.at(-1).commands,[129,135,130,135]);
});

test('SF2CE latch fades use driver updates and separate FM and OKI attenuation',()=>{
  const {sequence:{fadeState425},calls}=fixture();
  const idle={active:false,phase:0,fm:0,oki:0};
  for(const command of [0xf8,0xf9]) assert.deepEqual(fadeState425(command,0,100),idle);
  assert.deepEqual(fadeState425(0xf8,255,0),{active:true,phase:0xb000,fm:88,oki:0});
  assert.deepEqual(fadeState425(0xf8,255,1),{active:true,phase:0xb0ff,fm:39,oki:9});
  assert.deepEqual(fadeState425(0xf8,255,81),{active:false,phase:65535,fm:0,oki:0});
  assert.deepEqual(fadeState425(0xf9,255,71),{active:true,phase:18106,fm:35,oki:8});
  assert.equal(fadeState425(0xf9,255,74).oki,9);
  assert.deepEqual(fadeState425(0xf9,255,257),{active:false,phase:65535,fm:127,oki:31});
  assert.equal(fadeState425(0xf9,1,65534).active,true);
  assert.equal(fadeState425(0xf9,1,65535).active,false);
  for(const args of [[0xf0,1,0],[0xf9,256,0],[0xf8,-1,0],[0xf8,1,0.5],[0xf8,1,-1]])
    assert.throws(()=>fadeState425(...args),RangeError);
  assert.deepEqual(calls,[]);
});

test('SF2CE live fades use update time, ignore repeated speed and preserve the low phase byte',async()=>{
  const {sequence}=fixture();
  const song=sequence.create({FM1:[['TEMPO',128],['INSTR',0],['NOTE',13,7],['END']]},{okiMode:'driver'});
  assert.throws(()=>song.fade(0xf9,255),/Start/);
  await song.step();
  assert.throws(()=>song.fade(0xf9,256),RangeError);
  song.fade(0xf9,255);
  for(let i=0;i<55;i++) await song.step();
  const state=song.getState().fade;
  assert.equal(state.phase,1+110*255);
  assert.deepEqual(song.fade(0xf9,10),state);
  const reversed=song.fade(0xf8,128);
  assert.equal(reversed.phase,0xb093);
  assert.equal(reversed.fm,state.fm);
  assert.equal(song.getTrace().some(row=>row.mnemonic==='Fade in'),false);
  await song.step();
  assert.equal(song.getState().fade.phase,0xb193);
  assert.equal(song.fade(0xf8,0).fm,0);
  song.reset();
  assert.equal(song.getState().fade.active,false);
  const manual=sequence.create(source);
  await manual.step();
  assert.throws(()=>manual.fade(0xf8,1),/driver/);
});

test('fade changes update running loops without creating chip writes',async()=>{
  const {sequence,calls}=fixture();
  const song=sequence.create({FM1:[['TEMPO',256],['INSTR',0],['NOTE',13,1],['END']]},{okiMode:'driver'});
  await song.step();
  song.effect(1,11,{loop:true});
  const initial=calls.at(-1).loops[0];
  const traceLength=song.getTrace().length;
  for(const [command,speed] of [[0xf9,128],[0xf8,128],[0xf8,0]]){
    song.fade(command,speed);
    const {writes,commands,loops}=calls.at(-1);
    assert.deepEqual(writes,[]);
    assert.deepEqual(commands,[]);
    assert.deepEqual(loops,[speed ? {...initial,fadeCommand:command} : initial]);
    assert.equal(song.getTrace().length,traceLength);
  }
});

test('SF2CE fresh fade-in clears music slots, preserves an effect and does not rekey rests',async()=>{
  const {sequence,calls}=fixture();
  const song=sequence.create({FM1:[['TEMPO',256],['INSTR',0],['NOTE',13,1],['REST',1],['END']]},{okiMode:'driver'});
  await song.step();
  song.effect(2,11,{loop:true});
  song.fade(0xf8,255);
  assert.equal(song.getState().oki.effectMask,2);
  assert.deepEqual(calls.at(-1).commands,[0x68]);
  assert.equal(calls.at(-1).writes.length,205);
  assert.equal(song.getTrace().at(-1).slot,'Driver');
  await song.stepInstruction();
  song.fade(0xf9,0);
  song.fade(0xf8,255);
  assert.equal(calls.at(-1).writes.length,198);
  assert.equal(song.getState().oki.effectMask,2);
});

test('SF2CE driver clears sensitivity on all eight patches and fades only carriers',async()=>{
  const {sequence,calls}=fixture();
  const table=new Uint8Array(320), tracks={};
  for(let ch=0;ch<8;ch++){
    const record=demoFm425.slice(0,40);
    record[5]=8+ch;
    for(let op=0;op<4;op++) record[8+3*op]=op*12;
    table.set(record,ch*40);
    tracks['FM'+(ch+1)]=[['INSTR',ch],['NOTE',13,1],['END']];
  }
  const song=sequence.create(tracks,{okiMode:'driver',fmInstrumentTable:table});
  await song.step();
  const before=calls.at(-1).writes;
  song.effect(2,11,{loop:true});
  song.effect(4,11,{loop:true});
  song.fade(0xf8,255);
  const {writes,commands}=calls.at(-1);
  assert.deepEqual(commands,[0x28]);
  assert.equal(song.getState().oki.effectMask,10);
  for(let ch=0;ch<8;ch++){
    for(const batch of [before,writes]){
      const route=batch.findIndex(w=>w.register===0x20+ch);
      assert.deepEqual(batch[route-1],{register:0x38+ch,value:0});
    }
    for(let op=0;op<4;op++){
      const register=0x60+ch+8*op;
      const base=before.find(w=>w.register===register).value;
      const carrier=ch>=[7,5,4,0][op];
      assert.equal(writes.findLast(w=>w.register===register).value,carrier?Math.min(127,base+88):base);
    }
  }
});

test('SF2CE consumes a blocked tie and resumes only on the next eligible NOTE', async()=>{
  const batches=[];
  const api=createSequenceApi({prepare(){},stop(){},write:(_,commands,ticket)=>{
    if(commands.length) batches.push({commands,ticket});
  }});
  const song=api.sequence.create({OKI1:[['TEMPO',256],['INSTR',1],['REST',1],
    ['TOGGLE_TIE'],['NOTE',13,1],['TOGGLE_TIE'],['NOTE',14,1],
    ['TOGGLE_TIE'],['NOTE',15,1],['TOGGLE_TIE'],['NOTE',16,1],['NOTE',17,1],['END']]},
    {okiMode:'driver'});
  for(let t=0;t<=15;t++){
    await song.step();
    if(t===4) assert.ok(song.effect(1,1,{attenuation:0}));
    if(t===11) api.reportOki(batches.at(-1).ticket,0);
    if(t===12) assert.equal(song.getState().oki.effectMask,0);
  }
  assert.deepEqual(song.getTrace().filter(e=>e.mnemonic.startsWith('NOTE skipped'))
    .map(e=>[e.tick,e.mnemonic,e.commands]),[
      [6,'NOTE skipped · tie',[]],[9,'NOTE skipped · effect',[]],[12,'NOTE skipped · tie',[]]
    ]);
  assert.deepEqual(batches.map(b=>b.commands),[[139,16,139,16],[8,129,16,129,16],[139,16,139,16]]);
  song.stop();
});

test('1941 effect cancels a queued music start, survives lower priority and releases for the next note',async()=>{
  const batches=[];
  const api=createSequenceApi({prepare(){},stop(){},write:(_,commands,ticket)=>{
    if(commands.length) batches.push({commands,ticket});
  }});
  const song=api.sequence.create({OKI1:[['TEMPO',256],['INSTR',1],['NOTE',13,1],
    ['NOTE',14,1],['NOTE',15,1],['REST',1],['END']]},{version:'2.00',okiMode:'driver'});
  await song.step();
  assert.equal(song.effect(1,11,{priority:8,attenuation:2}),true);
  assert.equal(song.effect(1,1,{priority:7}),false);
  api.reportOki(batches[0].ticket,0);
  assert.equal(song.getState().oki.effectMask,1);
  for(let i=1;i<=3;i++) await song.step();
  assert.equal(song.getTrace().at(-1).mnemonic,'NOTE skipped · effect');
  assert.deepEqual(batches.map(b=>b.commands),[[8],[8,139,18]]);
  api.reportOki(batches[1].ticket,0);
  assert.equal(song.getState().oki.effectMask,0);
  for(let i=4;i<=7;i++) await song.step();
  assert.deepEqual(batches.slice(2).map(b=>b.commands),[[8],[129,16]]);
  assert.equal(song.getState().fade,undefined);
  song.stop();
});

test('1941 resumes an interrupted loop once per report and stops only owned slots',async()=>{
  const batches=[];
  const api=createSequenceApi({prepare(){},stop(){},write:(_,commands,ticket)=>batches.push({commands,ticket})});
  const song=api.sequence.create({OKI1:[['REST',2],['END']]},{version:'2.00',okiMode:'driver'});
  await song.step();
  song.effect(3,1,{loop:true,priority:3,attenuation:0});
  song.effect(3,11,{priority:5,attenuation:2});
  const old=batches.at(-1).ticket;
  api.reportOki(old,0);
  api.reportOki(old,0);
  assert.deepEqual(batches.map(b=>b.commands),[[32,129,64],[32,139,66],[129,64]]);
  song.effect(1,1);
  song.effect(4,1,{priority:0});
  assert.equal(song.getState().oki.effectMask,5);
  song.stopEffects();
  assert.deepEqual(batches.at(-1).commands,[8,32]);
  assert.equal(song.getState().oki.effectMask,0);
  assert.equal(song.getState().oki.slots[2].priority,0);
  song.stop();
});

test('4.25 delivers one fade carry to an existing loop, including a silent tick',async()=>{
  for(const [command,steps] of [[0xf8,81],[0xf9,257]]){
    const {sequence,calls}=fixture();
    const song=sequence.create({FM1:[['TEMPO',256],['again:'],['REST',1],['GOTO','again']]},{okiMode:'driver'});
    await song.step();
    song.effect(1,11,{loop:true});
    song.fade(command,255);
    for(let n=0;n<steps-1;n++)await song.step();
    assert.equal(song.getState().fade.active,true);
    await song.step();
    assert.equal(song.getState().fade.active,false);
    const carries=()=>calls.flatMap(call=>call.loops??[]).filter(group=>group.fadeCarry);
    assert.deepEqual(carries().map(group=>group.fadeCommand),[command]);
    await song.step();
    assert.equal(carries().length,1);
    song.reset();
  }
});

test('a finished Code song can cut its tail until the next song takes over',async()=>{
  const stops=[];
  const api=createSequenceApi({prepare(){},write(){},stop:at=>stops.push(at),error:assert.fail});
  const create=()=>api.sequence.create('TRACK OKI1\nTEMPO 256\nINSTR 1\nNOTE 13, 1\nEND',
    {okiMode:'driver',sampleBank:createKit()});
  const first=create(),second=create();
  await first.play();
  await until(()=>!api.active);
  assert.deepEqual(stops,[48]);
  first.stop();
  assert.deepEqual(stops,[48,undefined]);
  await first.play();
  await until(()=>!api.active);
  await second.play();
  first.stop();
  assert.deepEqual(stops,[48,undefined,48,undefined]);
  second.stop();
});

test('natural END retains looping OKI effects until the last stop or replay',async()=>{
  for(const version of ['2.00','4.25']){
    const calls=[],stops=[],ends=[];
    const api=createSequenceApi({prepare(){},write:(...args)=>calls.push(args),
      finishFm:at=>ends.push(at),stop:at=>stops.push(at),error:assert.fail});
    const song=api.sequence.create('TRACK FM1\nTEMPO 256\nREST 1\nEND',
      {version,okiMode:'driver',sampleBank:createKit()});
    await song.play();
    for(const v of [1,3]) song.effect(v,1,{loop:true});
    await until(()=>song.getState().status==='ended');
    assert.equal(api.active,true);
    assert.deepEqual(stops,[]);
    assert.deepEqual(ends,[48]);
    assert.deepEqual(calls.at(-1)[3].map(l=>l.voice),[1,3]);
    song.stopEffects(1);
    assert.deepEqual(calls.at(-1)[1],[8]);
    assert.equal(calls.at(-1)[5],48);
    assert.equal(calls.at(-1)[7],false);
    assert.equal(api.active,true);
    song.stopEffects();
    assert.deepEqual(calls.at(-1)[1],[32]);
    assert.equal(calls.at(-1)[7],true);
    assert.deepEqual(stops,[48]);
    assert.equal(api.active,false);
    await song.play();
    song.effect(2,1,{loop:true});
    await until(()=>song.getState().status==='ended');
    await song.play();
    assert.equal(song.getState().status,'playing');
    assert.deepEqual(stops,[48,undefined,undefined]);
    song.stop();
  }
});

test('4.25 drum recovery needs idle feedback for every voice and the current ticket',async()=>{
  for(const feedback of ['idle','other busy','missing','stale','mixed']){
    const gaps=[];
    const api=createSequenceApi({
      prepare(){},stop(){},error:assert.fail,
      write(writes,commands,ticket,loops,retries,ms,tied,stop,oneShot,okiIdleGap){
        if(!commands.length)return;
        gaps.push(!!okiIdleGap);
        if(feedback!=='missing')api.reportOki(feedback==='stale'?ticket-1:ticket,feedback==='other busy'?2:0);
      }
    });
    const song=api.sequence.create('TRACK OKI1\nTEMPO 256\nINSTR 1\nNOTE 12, 1\nNOTE 12, 1\nEND'+
      (feedback==='mixed'?'\nTRACK FM1\nNOTE 1, 1\nEND':''),{okiMode:'driver'});
    await song.play();
    await until(()=>song.getState().ended);
    assert.equal(gaps.length,2,feedback);
    assert.equal(gaps[1],feedback==='idle' || feedback==='mixed',feedback);
  }
});

test('2.00 recovers on a confirmed idle Stop, never on the deferred start',async()=>{
  for(const feedback of ['idle','busy','missing','stale']){
    const batches=[];
    const api=createSequenceApi({
      prepare(){},stop(){},error:assert.fail,
      write(writes,commands,ticket,loops,retries,ms,tied,stop,oneShot,gap){
        if(!commands.length)return;
        batches.push({commands,gap,ms});
        if(feedback!=='missing')api.reportOki(feedback==='stale'?ticket-1:ticket,feedback==='busy'?1:0);
      }
    });
    const song=api.sequence.create('TRACK OKI1\nTEMPO 256\nINSTR 1\nNOTE 13, 1\nNOTE 13, 1\nEND',
      {version:'2.00',okiMode:'driver'});
    await song.play();
    await until(()=>song.getState().ended);
    assert.deepEqual(batches.map(b=>b.commands),[[8],[129,16],[8],[129,16]]);
    assert.equal(batches[2].gap,feedback==='idle');
    for(const i of [1,3]){
      assert.equal(batches[i].ms-batches[i-1].ms,16);
      assert.equal(batches[i].gap,false);
    }
  }
});

test('Code ignores pending render lead replies across Stop and Pause/Resume',async()=>{
  for(const action of ['stop','resume','error']){
    const requests=[],writes=[],errors=[];
    const api=createSequenceApi({
      prepare(){},stop(){},pause(){},error:e=>errors.push(e.message),
      leadMs:at=>new Promise((resolve,reject)=>requests.push({at,resolve,reject})),
      write:(_,commands,ticket)=>writes.push({commands,ticket})
    });
    const song=api.sequence.create('TRACK OKI1\nTEMPO 256\nINSTR 1\nNOTE 12, 1\nNOTE 12, 1\nEND',{okiMode:'driver'});
    await song.play();
    await until(()=>requests.length===1);
    assert.equal(requests[0].at,48);
    if(action==='resume'){
      song.pause();
      song.resume();
      await until(()=>requests.length===2);
      requests[0].resolve(0);
      await wait(10);
      assert.equal(writes.length,1);
      requests[1].resolve(240);
      await until(()=>requests.length===3);
      assert.equal(requests[2].at,48);
      api.reportOki(writes[0].ticket,0);
      requests[2].resolve(220);
      await until(()=>writes.length===2);
      assert.deepEqual(writes[1].commands,writes[0].commands);
      song.stop();
    }else{
      if(action==='stop')song.stop();
      requests[0].reject(Error('host failed'));
      await wait(10);
      assert.equal(writes.length,1);
    }
    assert.deepEqual(errors,action==='error'?['host failed']:[]);
    assert.equal(song.getState().status,'stopped');
  }
});

test('Magic Sword groups OKI stops, repeats pairs and skips out-of-range attacks',async()=>{
  const {sequence,calls}=fixture();
  const text=['TRACK OKI3','INSTR 11','VOL 8','NOTE 1, 1','VOL 0','NOTE 1, 1','END',
    'TRACK OKI1','INSTR 1','VOL 1','NOTE 1, 1','END'].join('\n');
  const options={version:'3.50',okiMode:'driver',voice:2,attenuation:7};
  const song=sequence.create(text,options);
  await song.step();
  assert.deepEqual(calls.find(c=>c.commands)?.commands,[40,129,24,129,24,139,65,139,65]);
  for(let i=0;i<3;i++)await song.step();
  assert.equal(song.getTrace().at(-1).mnemonic,'NOTE skipped · volume');
  assert.equal(calls.filter(c=>c.commands?.length).length,1);
  const manual=sequence.create(text,{...options,okiMode:'manual'});
  await manual.step();
  assert.deepEqual(manual.getTrace().flatMap(g=>g.commands),[129,39,139,39]);
});

test('Magic Sword effect master differs from BGM and ties suppress a retrigger',async()=>{
  const {sequence}=fixture();
  const song=sequence.create('PRIORITY 1\nTRACK OKI4\nINSTR 1\nVOL 8\nTOGGLE_TIE\nNOTE 1, 1\nNOTE 1, 1\nEND',
    {version:'3.50',okiMode:'driver'});
  for(let i=0;i<=3;i++)await song.step();
  assert.deepEqual(song.getTrace().flatMap(g=>g.commands),[64,129,128,129,128]);
  assert.equal(song.getTrace().at(-1).mnemonic,'NOTE skipped · tie');
});

test('3.50 direct effects claim exactly one slot until idle, then wait for a new music NOTE',async()=>{
  const batches=[];
  const api=createSequenceApi({prepare(){},stop(){},write:(_,commands,ticket)=>batches.push({commands,ticket})});
  const song=api.sequence.create({OKI2:[['INSTR',1],['NOTE',1,1],['NOTE',1,1],['NOTE',1,1],['END']]},
    {version:'3.50',okiMode:'driver'});
  await song.step();
  assert.ok(song.effect(2,11,{priority:5}));
  const old=batches.at(-1);
  assert.ok(!song.effect(2,1,{priority:4}));
  assert.ok(song.effect(2,1,{priority:5}));
  assert.ok(song.effect(2,11,{priority:6}));
  assert.deepEqual(batches.at(-1).commands,[16,139,33,139,33]);
  api.reportOki(old.ticket,0);
  assert.equal(song.getState().oki.effectMask,2);
  for(let i=0;i<3;i++)await song.step();
  assert.equal(song.getTrace().at(-1).mnemonic,'NOTE skipped · effect');
  const count=batches.length;
  api.reportOki(batches.at(-1).ticket,0);
  assert.equal(song.getState().oki.effectMask,0);
  assert.equal(batches.length,count);
  for(let i=0;i<3;i++)await song.step();
  assert.deepEqual(batches.at(-1).commands,[16,129,33,129,33]);
  song.stop();
});

test('3.50 restores the highest saved loop and cancels a pending restart on Stop',async()=>{
  const batches=[];
  const api=createSequenceApi({prepare(){},stop(){},write:(_,commands,ticket)=>batches.push({commands,ticket})});
  const song=api.sequence.create('TRACK OKI1\nREST 3\nEND',{version:'3.50',okiMode:'driver'});
  await song.step();
  assert.ok(song.effect(4,11,{priority:4,loop:true}));
  assert.ok(song.effect(4,1,{priority:8}));
  assert.ok(!song.effect(4,1,{priority:3,loop:true}));
  assert.equal(song.getState().oki.slots[3].saved.priority,4);
  assert.ok(!song.effect(4,11,{priority:6,loop:true}));
  api.reportOki(batches.at(-1).ticket,0);
  assert.equal(song.getState().oki.slots[3].pending,true);
  await until(()=>song.getTrace().at(-1).mnemonic==='Effect restart');
  assert.deepEqual(batches.at(-1).commands,[64,139,129,139,129]);
  api.reportOki(batches.at(-1).ticket,0);
  song.stopEffects(4);
  const count=batches.length;
  await wait(32);
  assert.equal(batches.length,count);
  assert.equal(song.getState().oki.slots[3].priority,0);
  assert.ok(song.effect(4,1,{priority:0}));
  assert.equal(song.getState().oki.effectMask,8);
  song.stop();
});

test('fm-bend keeps one audible carrier keyed through all four pitch changes',async()=>{
  const text=readFileSync(new URL('./sequencer/fm-bend.seq',import.meta.url),'utf8');
  for(const version of ['2.00','3.50','4.25','5.00','5.02']){
    const {sequence}=fixture();
    const seq=sequence.create(text,{version});
    for(let i=0;i<20 && !seq.getState().ended;i++)await seq.step();
    assert.ok(seq.getState().ended,version);
    const writes=seq.getTrace().filter(row=>row.mnemonic!=="END").flatMap(row=>row.writes);
    const values=r=>writes.filter(w=>w.register===r).map(w=>w.value);
    assert.deepEqual(values(0x30),[0,128,0,124,0],version);
    assert.equal(values(8).filter(v=>v&120).length,1,version);
    assert.ok(values(0x60).some(tl=>tl<127),version);
    assert.ok(writes.findIndex(w=>w.register===8 && w.value===0)>
      writes.findLastIndex(w=>w.register===0x30),version);
  }
});
