// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {compareRam,compareWrites,scoreWrites} from './compare_cps1_sequence.mjs';
import {assembleSong} from '../docs/synth-cps1/sequencer/assembler.js';

test('comparison aligns the first write and distinguishes timing from register order',()=>{
  const {writes}=scoreWrites('TRACK FM1\nINSTR 0\nGATE 255\nNOTE 7, 1\nEND',{ticks:1});
  const actual=writes.slice(26);
  const ref=actual.map((w,i)=>({...w,sample:200+i*3}));
  const result=compareWrites(ref,actual);
  assert.equal(result.firstWriteMismatch,null);
  assert.equal(result.firstTimingMismatch.index,1);
  assert.equal(result.firstTimingMismatch.delta,-3);
  assert.equal(result.maxPrefixDeltaSamples,6);
  assert.equal(compareWrites(ref,actual,6).firstTimingMismatch,null);
  assert.equal(compareWrites(actual,actual.toReversed()).firstWriteMismatch.index,0);
  assert.equal(compareWrites(ref,actual.slice(0,2)).firstWriteMismatch.index,2);
  assert.throws(()=>compareWrites([],actual),/Empty/);
  assert.throws(()=>compareWrites(ref.toReversed(),actual),/ordered/);
});

test('binary and text score deadlines agree across gates and simultaneous OKI starts',()=>{
  const source='TRACK FM1\nINSTR 0\nGATE 255\nNOTE 7, 1\nEND\nTRACK OKI1\nINSTR 1\nNOTE 12, 1\nEND';
  const image=assembleSong(source,{version:'4.25',base:0x4000});
  const a=scoreWrites(source,{ticks:4});
  assert.deepEqual(scoreWrites(image,{ticks:4}),a);
  assert.deepEqual([...a.writes.slice(0,2),...a.writes.slice(31)].map(w=>[w.sample,w.chip,w.value]),
    [[0,'MSM6295',139],[0,'MSM6295',17],...Array.from({length:9},(_,i)=>[Math.round((16+i)*16*44.1),'YM2151',0])]);
  assert.throws(()=>scoreWrites(source,{ticks:0}),/ticks/);
});

const sourceRam='TRACK FM1\nTEMPO 128\nGATE 128\nNOTE 13, 1\nEND';
const ramMap={slot:'FM1',wait:[0xd000],gate:[0xd001],tempo:[0xd003,0xd002],boundary:0xd004};
const vector={port:'vectorRead'};
const store=(offset,value)=>({port:'workRam',access:'W',address:0xd000+offset,value});
const ramBus=[vector,store(0,3),store(1,1),store(2,0),store(3,128),store(4,0),
  vector,vector,store(0,2),store(1,0),store(4,0)].map((e,id)=>({...e,id}));

test('RAM comparison retains untouched tempo bytes and checks optional IRQ spacing',()=>{
  const config={ticks:2,ramMap:{...ramMap,compareVectors:true}};
  assert.equal(compareRam(ramBus,sourceRam,config).matchedTicks,2);
  const early=ramBus.filter(e=>e.id!==7);
  const mismatch=compareRam(early,sourceRam,config).firstMismatch;
  assert.equal(mismatch.busEvent,10);
  assert.equal(mismatch.expected.vectorOffset,2);
  assert.equal(mismatch.observed.vectorOffset,1);
  assert.equal(compareRam(early,sourceRam,{ramMap,ticks:2}).matchedTicks,2);
});

test('missing observations cannot match zero and a short capture fails at its first missing tick',()=>{
  const check=bus=>compareRam(bus,sourceRam,{ramMap,ticks:2}).firstMismatch;
  assert.equal(check(ramBus.filter(e=>e.id!==3)).observed.tempo,null);
  assert.equal(check(ramBus.slice(0,-1)).tick,1);
  assert.equal(check(ramBus.slice(0,-1)).observed,null);
  assert.equal(check(ramBus.map(e=>e.id===9?store(1,1):e)).observed.gate,1);
  assert.throws(()=>compareRam(ramBus,sourceRam,{ramMap:{...ramMap,gate:ramMap.wait},ticks:2}),/Overlapping/);
});

const duetRam='TRACK FM1\nGATE 255\na:\nNOTE 13, 1\nLOOP 0, 2, a\nEND\nTRACK FM2\nEND';
const duetMap={boundary:0xd009,tempo:[0xd000],tracks:[
  {slot:'FM2',wait:[0xd001],gate:[0xd002],marker:0xd003},
  {slot:'FM1',wait:[0xd004],gate:[0xd005],marker:0xd006,loops:{0:[0xd007]}}
]};
const duetBus=[
  store(0,32),store(1,0),store(2,0),store(4,3),store(5,2),store(7,0),
  store(6,0),store(3,0),store(9,0),
  store(4,2),store(5,1),store(6,0),store(9,0),
  store(4,1),store(5,0),store(6,0),store(9,0),
  store(4,3),store(5,2),store(7,2),store(6,0),store(9,0)
];
const checkDuet=(bus,ramMap=duetMap)=>compareRam(bus,duetRam,{ticks:4,ramMap});

test('track markers follow score order through END, with silent waiting ticks',()=>{
  assert.equal(checkDuet(duetBus).matchedTicks,4);
  const reversed=duetBus.slice();
  [reversed[6],reversed[7]]=[reversed[7],reversed[6]];
  const mismatch=checkDuet(reversed).firstMismatch;
  assert.equal(mismatch.expected.order,'FM1,FM2');
  assert.equal(mismatch.observed.order,'FM2,FM1');
  assert.equal(checkDuet(duetBus.toSpliced(7,1)).firstMismatch.tick,0);
  assert.equal(checkDuet(duetBus.toSpliced(11,0,store(6,0))).firstMismatch.tick,1);
});

test('RAM counter mismatches identify track, loop slot and first affected tick',()=>{
  const {firstMismatch:m}=checkDuet(duetBus.with(-3,store(7,1)));
  assert.equal(m.tick,3);
  assert.equal(m.expected['FM1.loop0'],2);
  assert.equal(m.observed['FM1.loop0'],1);
  const [a,b]=duetMap.tracks;
  const change=props=>checkDuet(duetBus,{...duetMap,tracks:[a,{...b,...props}]});
  assert.throws(()=>change({marker:a.marker}),/marker/);
  assert.throws(()=>change({loops:{4:[0xd007]}}),/loop slot/);
  assert.throws(()=>change({slot:a.slot}),/Duplicate/);
  assert.equal(change({pc:[0xd00a,0xd00b]}).firstMismatch.observed['FM1.pc'],null);
});

test('RAM comparison detects a note flag difference even with the same wait and gate',()=>{
  const config={ticks:1,ramMap:{...ramMap,noteFlags:[0xd005]}};
  const compare=value=>compareRam([store(5,value),...ramBus],sourceRam,config);
  assert.equal(compare(0).matchedTicks,1);
  const {expected,observed}=compare(32).firstMismatch;
  assert.deepEqual(observed,{...expected,noteFlags:32});
});

test('compare selected FM keys per boundary, including missing, extra and delayed releases',()=>{
  const key=value=>({port:'ymData',access:'W',register:8,value});
  const source=sourceRam.replace('NOTE','INSTR 0\nNOTE');
  const config={ticks:2,ramMap:{...ramMap,compareKeys:true}};
  const check=(first,second)=>compareRam([...first,...ramBus.slice(0,6),...second,...ramBus.slice(6)],source,config);
  assert.equal(check([key(121),key(120)],[key(0)]).matchedTicks,2);
  assert.equal(check([key(120)],[]).firstMismatch.expected.keys,'0');
  assert.equal(check([key(120),key(0)],[]).firstMismatch.tick,0);
  assert.equal(check([key(120)],[key(0),key(0)]).firstMismatch.observed.keys,'0,0');
  assert.throws(()=>check([{...key(120),register:undefined}],[]),/Re-import/);
});

test('KC/KF and key bytes retain order, duplicates and slot identity in one tick',()=>{
  const write=(register,value)=>({port:'ymData',access:'W',register,value});
  const source=sourceRam.replace('NOTE','INSTR 0\nBEND 255\nPORTAMENTO 0\nNOTE').replace('13,','14,');
  const map={...ramMap,comparePitch:true,compareKeys:true,bendRaw:[0xd005],portamentoRate:[0xd006]};
  const kc=write(40,14), kf=write(48,255), attack=write(8,120);
  const check=(writes,opts=map)=>compareRam([...writes,store(5,255),store(6,0),...ramBus],source,
    {ticks:1,ramMap:opts});
  assert.equal(check([write(41,7),kc,write(49,8),kf,attack]).matchedTicks,1);
  assert.equal(check([attack,kc,kf]).firstMismatch.expected.pitchWrites,'40=14,48=255,8=120');
  assert.equal(check([kc,kf,kf,attack]).firstMismatch.tick,0);
  assert.equal(check([kc,attack]).firstMismatch.tick,0);
  assert.equal(check([kc,kf],{...map,compareKeys:false}).matchedTicks,1);
  assert.throws(()=>compareRam(ramBus,sourceRam,{ticks:1,ramMap:map}),/Set bendRaw/);
  const wrong=check([kc,kf,attack],{...map,portamentoRate:[0xd007]}).firstMismatch;
  assert.equal(wrong.observed.portamentoRate,null);
  assert.equal(wrong.expected.portamentoRate,0);
});

test('compare route and TL order, repeated levels and raw master volume separately',()=>{
  const source=sourceRam.replace('NOTE','VOL 127\nPAN 16\nMASTER_VOL 0\nINSTR 1\nVOL 96\nPAN 0\nNOTE');
  const map={...ramMap,volume:[0xd005],pan:[0xd006],masterVolume:[0xd007],compareLevels:true};
  const write=(register,value)=>({port:'ymData',access:'W',register,value});
  const bytes=[write(32,228),write(32,100),write(96,16),write(104,127),write(112,127),write(120,127)];
  const check=(events,master=0)=>compareRam([...events,store(5,96),store(6,0),store(7,master),...ramBus],
    source,{ticks:1,ramMap:map});
  assert.equal(check([...bytes,write(97,1),write(33,0)]).matchedTicks,1);
  assert.equal(check(bytes,1).firstMismatch.expected.masterVolume,0);
  assert.equal(check(bytes.toSpliced(4,1)).firstMismatch.tick,0);
  assert.equal(check([...bytes,write(96,17)]).firstMismatch.tick,0);
  assert.equal(check(bytes.with(1,write(32,164))).firstMismatch.tick,0);
});
