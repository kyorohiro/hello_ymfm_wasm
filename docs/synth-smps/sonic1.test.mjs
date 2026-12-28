// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSonic1,decode,step,cursor} from './driver.js';
import {reachable} from './instructions.js';
import {advance,startClock,startOneUp} from './clock.js';

import {sonic1Probe} from './demo.js';
import {createYm2612} from '../js/ym2612.js';
import factory from '../generated/ym2612_wasm.js';
import {readFile} from 'node:fs/promises';
import {renderFrame} from './audio.js';

const make=(...ops)=>parseSonic1(Uint8Array.of(0,10+ops.length,1,0,1,6,0,10,0,0,...ops,0));
test('Sonic 1 big-endian header, relative call, return and backward loop',()=>{
  const song=make(0xf8,0,7, 0xf7,0,2,0xff,0xf9, 0xf2, 0xed,0xe3);
  assert.equal(song.voice,21);
  const state=cursor(song.tracks[0]);
  for(const pc of [10,19,20,13,10,19,20,13,18]) assert.equal(step(song,state).pc,pc);
  assert.ok(state.stopped);

});
test('Sonic 1 jump displacement is signed and relative to its low byte',()=>{
  const song=make(0xf6,0xff,0xfe);
  assert.equal(decode(song,10).target,10);
  assert.equal(reachable(song,song.tracks[0],13).size,1);
});
test('Sonic 1 special FM4 stop ends analysis and cannot fall into FM data',()=>{
  const song=make(0xee);
  assert.equal(reachable(song,song.tracks[0],11).size,1);
  const state=cursor(song.tracks[0]);
  step(song,state);
  assert.ok(state.stopped);
  assert.throws(()=>decode(make(0xf8,0),10),/Truncated/);
  assert.throws(()=>reachable(make(0xf6,0,1),song.tracks[0],13),/outside/);
});

test('DAC stop ends the update, EA reloads and zero wraps after 256 updates',()=>{
  const clock=startClock(parseSonic1(sonic1Probe([0xea,2,0x80,10,0xf2],6)));
  for(const [ticks,remaining] of [[1,5],[2,2],[3,1],[3,2],[4,1]]) {
    advance(clock);
    assert.deepEqual([clock.ticks,clock.accumulator],[ticks,remaining]);
  }
  const zero=startClock(parseSonic1(sonic1Probe([0x80,0,0xf2],0)));
  for(let i=0;i<258;i++) advance(zero);
  assert.equal(zero.ticks,257);
  assert.equal(zero.tracks[1].wait,1);
  advance(zero);
  assert.ok(zero.ended);
});

test('68000 voice byte order, algorithm 4 carriers and TL before pan',()=>{
  const bytes=sonic1Probe([0xef,0,0xa5,1,0xe6,1,0x80,4,0xf2]);
  bytes[13]=3;
  bytes.set([4,1,2,3,4],bytes[1]);
  const writes=[];
  const clock=startClock(parseSonic1(bytes),(reg,value)=>writes.push([reg,value]));
  writes.length=0;
  advance(clock);
  assert.deepEqual(writes,[]); // F2 in the synthetic DAC track
  advance(clock);
  assert.deepEqual(writes.slice(1,5),[[0x30,1],[0x38,2],[0x34,3],[0x3c,4]]);
  assert.deepEqual(writes.slice(21,26),[[0x40,24],[0x48,50],[0x44,56],[0x4c,67],[0xb4,192]]);
  writes.length=0;
  advance(clock);
  assert.deepEqual(writes.slice(0,2),[[0x48,51],[0x4c,68]]);
});

test('Sonic 1 FM drives the YM2612 WASM output',async()=>{
  const chip=await createYm2612(factory,{wasmBinary:await readFile(new URL('../generated/ym2612_wasm.wasm',import.meta.url))});
  try {
    chip.reset();
    const clock=startClock(parseSonic1(sonic1Probe()),(r,v,p)=>chip.writeRegister(r,v,p));
    renderFrame(clock,chip); // DAC stop
    const {left,right}=renderFrame(clock,chip);
    for(const out of [left,right]) assert.ok(out.some(v=>Math.abs(v)>0.001));
  } finally {chip.dispose();}
});

import {sonic1PSG,sonic1DAC} from './sonic1_banks.js';
import {initPSG,updatePSG,commandPSG} from './psg.js';
import {advanceDACIdle,triggerDAC,renderDAC} from './dac.js';

test('retail PSG list uses big-endian lengths and holds the last level',()=>{
  const bytes=Uint8Array.of(76,83,84,95,69,78,86,9,...Array(9).fill([0,3,1,4,128]).flat());
  const bank=sonic1PSG(bytes);
  assert.equal(bank.periods[69],0);
  assert.throws(()=>sonic1PSG(bytes.slice(0,-1)),/Invalid/);
  const writes=[];
  const t={label:'PSG1',event:129,transpose:0,envelope:1,volume:2};
  t.psg=initPSG(t,bank,v=>writes.push(v));
  updatePSG(t,true);
  updatePSG(t,false);
  updatePSG(t,false);
  assert.deepEqual(writes,[134,53,147,150]);
  t.psg.transpose=-4;
  updatePSG(t,true);
  assert.equal(writes.at(-1),159);
  assert.equal(t.psg.skipped,1);
});

test('retail DAC clock and persistent timpani speed stay local to the player',()=>{
  const bank=sonic1DAC([850,1904,4118].map(n=>new Uint8Array(n).fill(0x19)));
  const d={bank,write:()=>{}};
  triggerDAC(d,130);
  assert.deepEqual([...d.sample.pcm.slice(0,2)],[129,128]);
  const out=new Float32Array(441);
  renderDAC(d,{generateStereoView:()=>({left:out,right:out})},441,44100);
  assert.equal(d.index,235);
  triggerDAC(d,136);
  triggerDAC(d,129);
  triggerDAC(d,131);
  renderDAC(d,{generateStereoView:()=>({left:out,right:out})},16,44100);
  assert.equal(d.sample.delay,18);
  assert.equal(bank.get(131).delay,27);
});

import {createProject} from './project.js';
import {exportProject,importProject} from './project_zip.js';
import {readZipEntries} from '../vgm_analyzer/zip_reader.js';
import {sonic1Effects,readSonic1Effects} from './sonic1_sfx_rom.js';
import {crc32,createStoredZipBytes} from '../vgm_analyzer/stored_zip.js';
import {branchBytes} from './instructions.js';
import {voiceDraft} from './voice.js';
import {previewTrack} from './voice_preview.js';

test('68000 Source relocates branch targets, track offsets and FM bank together',()=>{
  const original=make(0xf8,0,7, 0xf7,0,2,0xff,0xf9, 0xf2, 0xed,0xe3);
  const p=createProject(original);
  p.selectTrack('Source');
  p.listing.draft=p.listing.text.replace('LOOP','REST 3\n    LOOP');
  const song=p.apply();
  assert.equal(song.voice,23);
  assert.equal(decode(song,10).target,21);
  assert.equal(decode(song,15).target,10);
  assert.equal(song.bytes[21],0xed);
  assert.throws(()=>branchBytes(song,0,32769),/signed/);
  p.selectTrack('DAC');
  p.listing.draft=p.listing.text.replace('REST 3','REST 4');
  assert.deepEqual(p.apply().bytes,song.bytes.with(14,4));
  p.addTrack('PSG');
  assert.equal(p.song.tracks[0].pc,16);
  assert.equal(decode(p.song,16).target,27);
});

test('68000 voice edits preserve the extra byte and use the same slots in preview and ZIP',async()=>{
  const bytes=Uint8Array.of(...sonic1Probe(),0xab);
  const p=createProject(parseSonic1(bytes));
  p.selected='fm/00.hex';
  const file=p.files.get(p.selected);
  const draft=voiceDraft(file.text,true);
  draft.edit(2,'multi',3);
  file.draft=draft.edit(3,'multi',5);
  const writes=[];
  previewTrack(draft.bytes,(r,v)=>writes.push([r,v]),true).refresh();
  assert.deepEqual(writes.slice(2,4),[[0x38,3],[0x34,5]]);
  p.apply();
  p.duplicateVoice();
  assert.equal(p.song.bytes.at(-1),0xab);
  p.removeVoice();
  const saved=await importProject(await readZipEntries(exportProject(p),crc32));
  assert.equal(saved.song.profile,'sonic1');
  assert.deepEqual(saved.song.bytes,bytes.with(bytes[1]+2,3).with(bytes[1]+3,5));
});

import {completions} from './completion.js';
import {lineGuide,sonic1Guide} from './guide.js';
import {headerDraft} from './header_editor.js';

test('68000 command hints and tempo remain separate from the Z80 profile',()=>{
  assert.equal(completions('CLEAR',5,5,new Map()).length,0);
  assert.equal(completions('CLEAR',5,5,new Map(),true)[0].insert,'CLEAR_PUSH');
  assert.match(lineGuide('TEMPO 6',true,sonic1Guide),/countdown/);
  const project=createProject(parseSonic1(sonic1Probe()));
  const header=headerDraft(project);
  assert.equal(header.profile,'sonic1');
  project.files.get('sequence.hex').draft=header.tempo.set(12);
  assert.equal(project.apply().tempo,12);
});

import {openCollection} from './collection.js';

test('SMP collection shares PSG and DAC edits but keeps FM drafts and bank tails local',async()=>{
  const psg=sonic1PSG(Uint8Array.of(76,83,84,95,69,78,86,9,...Array(9).fill([0,2,1,128]).flat()));
  const dac=sonic1DAC([850,1904,4118].map(n=>new Uint8Array(n).fill(0x19)));
  const inputs=[sonic1Probe(),Uint8Array.of(...sonic1Probe(),0xab)];
  const group=await openCollection(inputs.map((bytes,i)=>({
    path:i?'B.SMP':'A.smp',read:()=>bytes,psg,dac
  })),undefined,'sonic1');
  const [a,b]=group.songs.map(s=>s.project);
  a.selected='psg/01.hex';
  a.files.get(a.selected).draft='02 05';
  a.apply();
  assert.equal(b.song.psg.envelopes[1][1],5);
  b.selected='dac/81.hex';
  b.files.get(b.selected).draft='82 03';
  b.apply();
  assert.equal(a.song.dac.get(129).delay,3);
  a.files.get('fm/00.hex').draft='local';
  b.files.get('psg/01.hex').draft='shared';
  const copy=await importProject(await readZipEntries(exportProject(b),crc32));
  assert.equal(copy.folder,'songs/B');
  const first=copy.collection.entries[0].project;
  assert.deepEqual(first.song.bytes,inputs[0]);
  assert.deepEqual(copy.song.bytes,inputs[1]);
  assert.equal(first.files.get('fm/00.hex').draft,'local');
  assert.notEqual(copy.files.get('fm/00.hex').draft,'local');
  assert.equal(first.files.get('psg/01.hex').draft,'shared');
  assert.equal(first.song.dac,copy.song.dac);
  assert.equal(copy.song.dac.get(129).delay,3);
  assert.equal(copy.song.psg.envelopes[1][1],5);
});

import {prepareBank} from './sfx.js';
import {queueEffect,triggerEffect} from './clock.js';

test('68000 SFX use independent local offsets, override FM3 and PSG3, then release each slot',async()=>{
  const voice=sonic1Probe().slice(-25);
  const bytes=Uint8Array.of(0,24,1,2,128,2,0,16,0,0,128,192,0,21,0,0,
    239,0,165,3,242,165,2,242,...voice);
  const project=createProject(parseSonic1(sonic1Probe()));
  project.effects=prepareBank(['da.sfx','b5.sfx'].map(name=>({name,bytes})),'sonic1');
  const copy=await importProject(await readZipEntries(exportProject(project),crc32));
  const {effects,bank}=copy.effects;
  assert.equal(effects.length,2);
  const song=copy.song;
  song.psg=sonic1PSG(Uint8Array.of(76,83,84,95,69,78,86,9,...Array(9).fill([0,2,1,128]).flat()));
  song.tracks.find(t=>t.label==='FM1').label='FM3';
  const writes=[],psg=[];
  const clock=startClock(song,(r,v)=>writes.push([r,v]),v=>psg.push(v));
  advance(clock);
  psg.length=writes.length=0;
  queueEffect(clock,effects[0],bank);
  advance(clock);
  assert.deepEqual([...clock.effects.keys()],['FM3','PSG3']);
  assert.equal(clock.effects.get('FM3').fm.sonic1,true);
  assert.ok(writes.some(([reg,v])=>reg===40 && v===0xf2));
  assert.deepEqual(psg.slice(0,2),[0xdf,0xff]);
  advance(clock);
  advance(clock);
  assert.deepEqual([...clock.effects.keys()],['FM3']);
  advance(clock);
  assert.equal(clock.effects.size,0);
  assert.equal(triggerEffect(clock,effects[0],bank),'da.sfx');
  assert.equal(triggerEffect(clock,effects[1],bank),'b5.sfx');
});

test('Sonic 1 SFX validate offsets, relative jumps and driver profile',()=>{
  const read=bytes=>prepareBank([{name:'local.sfx',bytes:Uint8Array.from(bytes)}],'sonic1').effects[0];
  const header=[0,0,1,1,128,4,0,10,0,0];
  const fx=read([...header,246,0,2,0,242]);
  const t=cursor(fx.tracks[0]);
  assert.equal(step(fx,t).target,14);
  assert.equal(step(fx,t).name,'END');
  assert.throws(()=>read([...header.slice(0,6),10,0,0,0,242]),/offset/);
  assert.throws(()=>triggerEffect(startClock({tracks:[]}),fx,{}),/mismatch/);
});

test('retail PSG adjacent words use ten-bit tone writes including zero and detune wrap',()=>{
  const bank=sonic1PSG(Uint8Array.of(76,83,84,95,69,78,86,9,...Array(9).fill([0,2,1,128]).flat()));
  for(const [transpose,low,high] of [[70,5,4],[75,0,0],[-3,0,0],[-2,10,57],[-1,12,33]]) {
    const writes=[];
    const t={label:'PSG1',event:129,transpose,envelope:0,volume:2,last:{op:129}};
    const p=t.psg=initPSG(t,bank,v=>writes.push(v));
    updatePSG(t,true);
    assert.equal(p.outOfTable,1);
    assert.deepEqual(writes,[128|low,high,146]);
    p.transpose=0;
    p.detune=-1;
    t.last={op:3};
    updatePSG(t,true);
    const adjusted=((high*16+low)-1)&1023;
    assert.deepEqual(writes.slice(-3),[128|(adjusted&15),adjusted>>4,146]);
  }
});

function fmFrames(events,tempo=0) {
  const writes=[];
  const clock=startClock(parseSonic1(sonic1Probe(events,tempo)),(reg,value)=>writes.push([reg,value]));
  advance(clock); // synthetic DAC track stops on the first update
  return ()=>{
    writes.length=0;
    advance(clock);
    return writes.slice();
  };
}

test('68000 gate expiry skips modulation once, later FM writes do not re-key',()=>{
  const frame=fmFrames([0xf0,1,1,2,4,0xe8,4,0xa5,9,0xf2],4);
  assert.deepEqual(frame(),[[0x28,0],[0xa4,26],[0xa0,132],[0x28,240]]);
  assert.deepEqual(frame(),[]); // wait
  assert.deepEqual(frame(),[[0xa4,26],[0xa0,134]]); // duration stalled
  assert.deepEqual(frame(),[[0xa4,26],[0xa0,136]]);
  assert.deepEqual(frame(),[[0x28,0]]);
  assert.deepEqual(frame(),[]); // reverse direction
  assert.deepEqual(frame(),[[0xa4,26],[0xa0,134]]);
  assert.deepEqual(frame(),[[0xa4,26],[0xa0,132]]);
});

test('68000 rest resets modulation around zero, signed delta wraps in a word',()=>{
  const frame=fmFrames([0xf0,0,1,255,4,0xa5,2,0x80,4,0xf2]);
  frame();
  assert.deepEqual(frame(),[[0xa4,26],[0xa0,131]]);
  assert.deepEqual(frame(),[[0x28,0]]);
  assert.deepEqual(frame(),[[0xa4,255],[0xa0,255]]);
});

test('68000 held duration keeps frequency and gate, explicit F0 clears bend',()=>{
  const frame=fmFrames([0xf0,0,1,2,8,0xe8,2,0xa5,2,0xe9,1,0xe7,0xf0,0,1,3,8,4,0xf2]);
  frame();
  assert.deepEqual(frame(),[[0xa4,26],[0xa0,134]]);
  assert.deepEqual(frame(),[[0xa4,26],[0xa0,132],[0x28,240]]);
  assert.deepEqual(frame(),[]); // gate expired during hold
  assert.deepEqual(frame(),[[0xa4,26],[0xa0,135]]);
});

test('68000 PSG rests advance the envelope and modulation without a pitch write',()=>{
  const writes=[];
  const t={label:'PSG1',event:128,last:{op:128},transpose:0,envelope:1,volume:0};
  const p=t.psg=initPSG(t,{sonic1:true,periods:[256],envelopes:[null,[1,2,3]]},v=>writes.push(v));
  commandPSG(p,{op:0xf0,raw:[0xf0,0,1,2,8]});
  updatePSG(t,true);
  updatePSG(t,false);
  assert.deepEqual(writes,[0x9f]);
  assert.deepEqual([p.index,p.bend],[2,2]);
  p.hold=true;
  t.last.op=t.event=129;
  updatePSG(t,true);
  updatePSG(t,false);
  assert.deepEqual(writes.slice(1),[0x80,16,0x93,0x84,16]);
});

test('68000 standalone E4 leaves DAC mode unchanged',()=>{
  const song=parseSonic1(sonic1Probe([0xe4]));
  song.dac=sonic1DAC([850,1904,4118].map(n=>new Uint8Array(n)));
  const modes=[];
  const clock=startClock(song,(r,v)=>{ if(r===0x2b) modes.push(v); });
  advance(clock);
  advance(clock);
  assert.ok(clock.ended && clock.restore);
  assert.deepEqual(modes,[128]);
});

test('Sonic 1 DAC retriggers at the next byte check, even across render chunks',()=>{
  const bank=sonic1DAC([850,1904,4118].map(n=>new Uint8Array(n).fill(0x19)));
  function retrigger(at) {
    let cycle=0;
    const writes=[];
    const stream={bank,write:(_,v)=>writes.push([cycle,v])};
    const left=new Float32Array(301),right=new Float32Array(301);
    const chip={generateStereoView(n) { cycle+=n; return {left,right}; }};
    function until(end) {
      while(cycle<end) renderDAC(stream,chip,Math.min(301,end-cycle),3579545);
    }
    advanceDACIdle(stream,10000,3579545);
    triggerDAC(stream,0x82);
    until(at);
    triggerDAC(stream,0x81);
    until(1500);
    return writes;
  }
  assert.deepEqual(retrigger(559),[[411,129],[523,128],[1004,129],[1402,128]]);
  assert.deepEqual(retrigger(560),[[411,129],[523,128],[712,129],[824,128],[1305,129]]);
});

test('Sonic 1 music pauses the DAC clock once per update, including idle poll time',()=>{
  const song=make(0x80,1,0x82,4,0xf2);
  song.dac=sonic1DAC([850,1904,4118].map(n=>new Uint8Array(n)));
  const writes=[];
  let time=0;
  const clock=startClock(song,reg=>{ if(reg===0x2a) writes.push(time); });
  writes.length=0;
  const rate=3579545;
  const out={left:new Float32Array(257),right:new Float32Array(257)};
  const chip={generateStereoView(n) { time+=n; return out; }};
  const d=clock.dac;
  advance(clock);
  const hold=d.pauseCycles;
  assert.ok(hold>0 && !d.active);
  advanceDACIdle(d,10000,rate);
  assert.equal(d.pauseCycles,0);
  assert.equal(d.remaining,(hold-10000)*rate);
  advance(clock);
  const first=d.pauseCycles+410+((5+hold-10000)%21+21)%21;
  while(time<first+1) renderDAC(d,chip,Math.min(257,first+1-time),rate);
  assert.deepEqual(writes,[first]);
  advance(clock);
  const next=first+112+d.pauseCycles;
  assert.ok(d.pauseCycles>0);
  while(time<next+1) renderDAC(d,chip,Math.min(257,next+1-time),rate);
  assert.deepEqual(writes,[first,next]);
  assert.equal(d.pauseCycles,0);
});

test('68000 regular SFX arbitrate by ID, alternate rings and clear push suppression on ED',()=>{
  const files=['bf','ae','a0','b5','ce','a7'].map(id=>({
    name:id+'.sfx',bytes:Uint8Array.of(0,0,1,1,128,2,0,10,0,0,0x80,2,0xed,0xf2)
  }));
  const {effects,bank}=prepareBank(files,'sonic1');
  const clock=startClock(parseSonic1(sonic1Probe()),()=>{});
  advance(clock);
  const play=i=>triggerEffect(clock,effects[i],bank);
  assert.equal(play(0),'bf.sfx');
  assert.equal(play(1),null);
  assert.equal(play(2),'a0.sfx');
  assert.equal(clock.sfxPriority,0x7f);
  for(let i=0;i<3;i++) advance(clock);
  assert.equal(clock.sfxPriority,0);
  assert.equal(play(3),'ce.sfx');
  assert.equal(play(3),'b5.sfx');
  assert.equal(play(5),'a7.sfx');
  assert.equal(play(5),null);
  for(let i=0;i<3;i++) advance(clock);
  assert.equal(play(5),'a7.sfx');
});

test('68000 raw noise attenuation wraps and exceptional PSG indices retain ten bits',()=>{
  for(const [index,expected] of [[73,[203,47,0]],[79,[192,0,0]]]) {
    const writes=[];
    const t={label:'PSG3',transpose:0,volume:16,envelope:0,event:129+index};
    t.psg=initPSG(t,{sonic1:true,periods:[]},v=>writes.push(v));
    t.psg.latch=224;
    updatePSG(t,true);
    assert.deepEqual(writes,expected);
  }
});

test('68000 FM effect loads its own TL, then applies retail voice-zero update behavior',()=>{
  const voice=new Uint8Array(25);
  voice[0]=7;
  voice.fill(12,21);
  const bytes=Uint8Array.of(0,17,1,1,128,2,0,10,0,0,0xef,0,0xe6,1,0xe0,1,0xf2,...voice);
  const {effects,bank}=prepareBank([{name:'test.sfx',bytes}],'sonic1');
  const tl=[];
  const clock=startClock(parseSonic1(sonic1Probe()),(r,v,p)=>{
    if(p===0 && r>=0x40 && r<=0x4f && r%4===2) tl.push(v);
  });
  advance(clock);
  tl.length=0;
  queueEffect(clock,effects[0],bank);
  advance(clock);
  assert.deepEqual(tl,[12,12,12,12,1,4,243,1]);
});

test('D0 advances behind FM4 effects and restores the correct voice in either end order',()=>{
  function fixture(name,algorithm,duration,stop) {
    const voice=new Uint8Array(25);
    voice[0]=algorithm;
    return {name,bytes:Uint8Array.of(0,15,1,1,128,4,0,10,0,0,0xef,0,128,duration,stop,...voice)};
  }
  for(const length of [1,5]) {
    const {effects,bank}=prepareBank([fixture('D0.sfx',3,4,0xee),fixture('BF.sfx',5,length,0xf2)],'sonic1');
    const song=parseSonic1(sonic1Probe());
    song.tracks.find(t=>t.label==='FM1').label='FM4';
    const voices=[];
    const clock=startClock(song,(r,v,p)=>{if(p===1 && r===0xb0) voices.push(v);});
    advance(clock);
    advance(clock);
    const bgm=clock.tracks.find(t=>t.label==='FM4').fm.voice[0];
    voices.length=0;
    queueEffect(clock,effects[0],bank);
    advance(clock);
    queueEffect(clock,effects[1],bank);
    advance(clock);
    assert.equal(clock.specialFM4.wait,3);
    for(let i=0;i<5;i++) advance(clock);
    assert.equal(clock.specialFM4,null);
    assert.equal(clock.effects.size,0);
    assert.deepEqual(voices,length===1?[3,5,3,bgm]:[3,5,bgm]);
  }
});

test('Sonic 1 ROM import refuses other revisions and ambiguous ZIPs',async()=>{
  assert.throws(()=>sonic1Effects(new Uint8Array(512*1024)),/CRC32 AFE05EEE/);
  const zip=createStoredZipBytes(['one.bin','two.md'].map(name=>({name,data:Uint8Array.of(0)})));
  await assert.rejects(readSonic1Effects({name:'test.ZIP',size:zip.length,arrayBuffer:()=>zip}),/just one/);
  await assert.rejects(readSonic1Effects({size:1024*1024+1}),/1 MiB/);
});

test('68000 startup clears TL only and DAC END holds the Z80 until the next update',()=>{
  const song=parseSonic1(sonic1Probe());
  song.dac=sonic1DAC([850,1904,4118].map(n=>new Uint8Array(n)));
  const writes=[];
  const clock=startClock(song,(r,v,p)=>writes.push([r,v,p]),v=>writes.push([v]));
  assert.equal(writes.length,51); // 49 driver writes and two renderer writes
  assert.deepEqual(writes.slice(6,30),[0,1,2].flatMap(ch=>
    [0,4,8,12].flatMap(op=>[0,1].map(p=>[0x40+ch+op,127,p]))));
  assert.deepEqual(writes.slice(35,39).map(w=>w[0]),[0x42,0x4a,0x46,0x4e]);
  const chip={sampleRate:()=>44100,generateStereoView:n=>({left:new Float32Array(n),right:new Float32Array(n)})};
  triggerDAC(clock.dac,129);
  renderFrame(clock,chip);
  assert.equal(clock.dac.index,0);
  renderFrame(clock,chip);
  assert.ok(clock.dac.index>0);
});

test('68000 1UP saves after TempoWait and fades back without a DAC mode write',()=>{
  const writes=[];
  const bgm=parseSonic1(sonic1Probe(undefined,3));
  const clock=startClock(bgm,(r,v)=>writes.push([r,v]));
  advance(clock);
  advance(clock);
  const prior=clock.tracks[1],wait=prior.wait;
  const cue={...parseSonic1(sonic1Probe([0xe4])),musicId:0x88};
  assert.throws(()=>startOneUp(clock,{...cue,musicId:0x98}),/1UP/);
  startOneUp(clock,cue);
  assert.equal(prior.wait,wait+1);
  advance(clock); // load
  assert.equal(clock.ticks,0);
  advance(clock); // DAC END
  startOneUp(clock,cue); // repeat is ignored
  writes.length=0;
  advance(clock);
  assert.equal(clock.tracks[1],prior);
  assert.equal(clock.accumulator,3);
  assert.equal(clock.fadeFrames,121);
  assert.ok(!writes.some(([r])=>r===0x2b));
  for(let i=0;i<121;i++) advance(clock);
  assert.equal(clock.fadeFrames,0);
});
