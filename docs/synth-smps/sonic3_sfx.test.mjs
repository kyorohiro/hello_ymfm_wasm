// SPDX-License-Identifier: BSD-3-Clause
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sfxHeaders,inspectSfx,sfxRequests} from './sonic3_sfx.js';

test('SFX requests retain aliases and parallel FM and PSG tracks',()=>{
  const pointers=new Uint8Array(346),bank=new Uint8Array(32768);
  for(let i=1;i<pointers.length;i+=2) pointers[i]=128;
  bank.set([32,128,1,2,128,2,16,128,254,3,128,192,17,128,0,1,242,242]);
  const rows=sfxHeaders(pointers,bank);
  const requests=sfxRequests(rows,true);
  assert.equal(requests.length,172);
  assert.equal(requests.some(r=>r.id===0xdc),false);
  assert.equal(requests.at(-3).id,0xdd);
  assert.ok(sfxRequests(rows,false).some(r=>r.id===0xdc));
  bank.fill(0);
  assert.equal(rows.length,173);
  assert.equal(rows[0].id,0x33);
  assert.equal(rows.at(-1).id,0xdf);
  assert.deepEqual(rows.at(-1).tracks,[
    {label:'FM3',pc:32784,transpose:-2,attenuation:3,first:'END'},
    {label:'PSG3',pc:32785,transpose:0,attenuation:1,first:'END'}
  ]);
  pointers[1]=0;
  assert.throws(()=>sfxHeaders(pointers,bank),/pointer/);
  pointers[0]=pointers[1]=255;
  assert.throws(()=>sfxHeaders(pointers,bank),/header/);
});

test('reject unrelated ROM images before parsing',async()=>{
  await assert.rejects(inspectSfx(new File([new Uint8Array(0x200000)],'wrong.bin')),/retail/);
});

import {effectFrames,sonic3Effect} from './sonic3_effect.js';
import {sonic3Clock} from './sonic3_clock.js';

test('SFX releases each slot separately while the music counter advances',()=>{
  const folder={driver:new Uint8Array(7168)};
  const header={divider:1,tracks:[
    {label:'FM4',pc:32768,attenuation:0,transpose:0},
    {label:'PSG2',pc:32771,attenuation:0,transpose:0}
  ]};
  const effect=sonic3Effect(header,Uint8Array.of(128,1,242,128,3,242),folder);
  const writes=[];
  const music=sonic3Clock({profile:'sonic3',tempo:0,tracks:[{label:'FM4',volume:0}]},
    folder,{ym:(r,v)=>writes.push([r,v]),psg:()=>{}});
  const fm=music.tracks[4].state;
  Object.assign(fm,{wait:10,voice:new Uint8Array(25),key:true});
  music.trigger(effect);
  music.tick();
  assert.equal(fm.wait,9);
  music.tick();
  assert.equal(writes.some(([r])=>r===0xb0),false);
  music.tick();
  assert.deepEqual([...music.effects.keys()],['PSG2']);
  assert.ok(writes.some(([r])=>r===0xb0));
  assert.equal(writes.some(([r,v])=>r===40 && v>=240),false);
  music.tick();
  music.tick();
  assert.equal(music.effects.size,0);
  assert.equal(fm.wait,5);
});

test('an endless effect is rejected before audition',()=>{
  const h={divider:1,tracks:[{label:'FM4',pc:32768}]};
  assert.throws(()=>effectFrames(h,Uint8Array.of(128,1,246,0,128),
    {driver:new Uint8Array(7168)}),/preview limit/);
});

test('a new request replaces only matching slots and preserves the other countdown',()=>{
  const folder={driver:new Uint8Array(7168)};
  const music=sonic3Clock({tempo:0,tracks:[]},folder,{ym:()=>{},psg:()=>{}});
  function fx(...labels) {
    const tracks=labels.map(label=>({label,pc:32768,attenuation:0,transpose:0}));
    return sonic3Effect({divider:1,tracks},Uint8Array.of(128,5,242),folder);
  }
  music.trigger(fx('FM4','PSG1'));
  music.tick();
  music.trigger(fx('FM4','FM5'));
  music.tick();
  music.tick();
  assert.equal(music.effects.get('PSG1').state.wait,4);
  assert.equal(music.effects.get('FM4').state.wait,5);
  assert.equal(music.effects.get('FM5').state.wait,5);
  for(let i=0;i<4;i++) music.tick();
  assert.deepEqual([...music.effects.keys()],['FM4','FM5']);
  music.tick();
  assert.equal(music.effects.size,0);
});

test('continuation consumes one repeat per track without restarting the loader',()=>{
  const folder={driver:new Uint8Array(7168)};
  const writes=[];
  const music=sonic3Clock({tempo:0,tracks:[]},folder,{ym:r=>writes.push(r)});
  const tracks=['FM4','FM5'].map(label=>({label,pc:32768,attenuation:0,transpose:0}));
  const effect=sonic3Effect({id:188,divider:1,tracks},Uint8Array.of(128,2,252,0,128,242),folder);
  music.trigger(effect);
  music.tick();
  music.tick();
  writes.length=0;
  music.trigger(effect);
  music.tick();
  assert.deepEqual(writes,[]);
  music.tick();
  assert.equal(music.effects.size,2);
  music.tick();
  music.tick();
  assert.equal(music.effects.size,0);
});

test('three host requests load in order after existing effects, the fourth waits',()=>{
  const log=[];
  const music=sonic3Clock({tempo:0,tracks:[]},{},{});
  for(const id of [90,60,80,70]) music.trigger({id,start(){
    log.push('load '+id);
    return [{state:{label:'FM4'},tick(){log.push('tick '+id);}}];
  }});
  music.tick();
  assert.deepEqual(log,['load 90','load 60','load 80']);
  assert.equal(music.pending.length,1);
  music.tick();
  assert.deepEqual(log.slice(3),['tick 80','load 70']);
  music.tick();
  assert.equal(log.at(-1),'tick 70');
});

test('PSG loader silences the previous PSG within a batch only',()=>{
  const folder={driver:new Uint8Array(7168)};
  const writes=[];
  const c=sonic3Clock({tempo:0,tracks:[]},folder,{psg:v=>writes.push(v)});
  const fx=label=>sonic3Effect({divider:1,tracks:[{label,pc:32768,attenuation:0,transpose:0}]},
    Uint8Array.of(128,5,242),folder);
  c.trigger(fx('PSG1'));
  c.trigger(fx('PSG2'));
  c.tick();
  assert.deepEqual(writes,[255,159,255]);
  writes.length=0;
  c.trigger(fx('PSG3'));
  c.tick();
  assert.deepEqual(writes,[159,191,255]);
});

test('FM4 restores the latest voice before processing music on the release frame',()=>{
  for(const wait of [2,3]) {
    const shared=new Uint8Array(50);
    shared[25]=7;
    const algorithms=[];
    const song={profile:'sonic3',tracks:[{label:'FM4',pc:32768,volume:0,transpose:0}],
      tempo:0,divider:1,global:true,voice:0x17d8,bytes:Uint8Array.of(0xef,1,0x81,100,0xf2),offset:pc=>pc-32768};
    const c=sonic3Clock(song,{driver:new Uint8Array(7168),shared},{
      ym:(r,v)=>{if(r===0xb0) algorithms.push(v);}
    });
    Object.assign(c.tracks[4].state,{wait,voice:shared.subarray(0,25)});
    c.trigger({start(){
      const state={label:'FM4',ticks:0};
      return [{state,tick(){state.stopped=++state.ticks===2;}}];
    }});
    c.tick();
    c.tick();
    assert.deepEqual(algorithms,[]);
    c.tick();
    assert.deepEqual(algorithms,wait===2?[7]:[0,7]);
  }
});

test('PSG3 mode writes bypass takeover but pitch and volume wait for release',()=>{
  for(const mode of [0,0xe3]) {
    const writes=[];
    const song={profile:'sonic3',tracks:[{label:'PSG3',pc:32768,volume:0,transpose:0}],
      tempo:0,divider:1,bytes:Uint8Array.of(0xf3,mode,0x81,100,0xf2),offset:pc=>pc-32768};
    const c=sonic3Clock(song,{driver:new Uint8Array(7168)},{psg:v=>writes.push(v)});
    Object.assign(c.tracks[8].state,{wait:2,noise:0xe5});
    c.trigger({start(){
      const state={label:'PSG3',ticks:0};
      return [{state,tick(){state.stopped=++state.ticks===2;}}];
    }});
    c.tick();
    c.tick();
    assert.deepEqual(writes,[0xdf,mode||0xff]);
    writes.length=0;
    c.tick();
    assert.deepEqual(writes,mode?[mode,0xc0,0,0xf0]:[0xc0,0,0xd0]);
  }
});

test('1UP discards every SFX without queuing or sounding it later',()=>{
  const c=sonic3Clock({tracks:[],tempo:0},{musicId:0xaa},{});
  for(let id=0x33;id<=0xdf;id++) assert.equal(c.trigger({id}),false);
  c.tick();
  assert.equal(c.pending.length,0);
  assert.equal(c.effects.size,0);
  c.state.command=0;
  c.tick();
  assert.equal(c.effects.size,0);
});

test('the restore boundary preserves host requests without running an empty backup',()=>{
  const c=sonic3Clock({tracks:[],tempo:0},{},{});
  c.state.command=0xff;
  c.trigger({id:0x33});
  assert.throws(()=>c.tick(),/previous music/);
  assert.equal(c.pending.length,1);
});

test('Knuckles reserves $DC for music in the host queue only',()=>{
  for(const knuckles of [true,false]) {
    const clock=sonic3Clock({tracks:[],tempo:0},{knuckles},{});
    if(knuckles) assert.throws(()=>clock.trigger({id:0xdc}),/Staff Roll/);
    else assert.ok(clock.trigger({id:0xdc}));
    assert.equal(clock.pending.length,knuckles?0:1);
  }
});
