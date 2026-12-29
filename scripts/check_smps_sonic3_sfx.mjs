// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {sonic3Clock,sonic3HostAction} from '../docs/synth-smps/sonic3_clock.js';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {sonic3Folder,sonic3LockOn} from '../docs/synth-smps/sonic3_folder.js';
import {sfxHeaders} from '../docs/synth-smps/sonic3_sfx.js';
import {effectFrames,sonic3Effect} from '../docs/synth-smps/sonic3_effect.js';
const [root,zip,probe,second]=process.argv.slice(2);
const files=root=>readdirSync(root,{recursive:true}).map(name=>[
  name.replaceAll('\\','/'),{arrayBuffer:()=>readFileSync(join(root,name))}
]);
const folder=second?await sonic3LockOn(files(root),files(second)):await sonic3Folder(files(root));
let remote;
let input=execFileSync('unzip',['-p',zip],{maxBuffer:2097152});
if(folder.knuckles) {
  console.log('Sonic & Knuckles Z80 with Sonic 3 SFX bank (local fixture only)');
  assert.ok(input.subarray(0xe767e,0xe77d8).equals(folder.driver.subarray(0x167e,0x17d8)));
  // Let the reference CPU select the actual Sonic 3 ROM pages, independently of the rip layout.
  if(second) remote=input.subarray(0x19*32768,0x1c*32768);
  const memory=Buffer.alloc(0x200000);
  input.copy(memory,0xf8000,0xf8000,0x100000);
  const driver=Buffer.from(folder.driver);
  for(const [id,song] of folder.songs) {
    if(second && (song.bankId&64)) continue;
    assert.ok([28,29].includes(song.bankId));
    assert.equal(driver.readUInt16LE(0x1618+2*(id-129)),song.base);
    memory.set(song.bytes,song.bankId*32768+song.base-32768);
  }
  input=Buffer.concat([memory,driver]);
}
const bank=input.subarray(0xf8000,0x100000);
const headers=sfxHeaders(folder.driver.subarray(0x167e,0x17d8),bank);
const raw=execFileSync(probe,['--frames'],{input,maxBuffer:16000000});
let frames=[],frame=[],ok=0,writes=0;
for(let i=0;i<raw.length;i+=3) {
  const [p,r,v]=raw.subarray(i,i+3);
  if(p===3){ frames.push(frame);frame=[];continue; }
  if(p!==4){frame.push([p,r,v]);writes++;continue;}
  assert.equal(v,0);
  assert.equal(r,0x33+ok);
  const actual=effectFrames(headers[ok],bank,folder);
  assert.deepEqual(actual.frames,frames,'Register mismatch for $'+r.toString(16));
  ok++;
  frames=[];
}
assert.equal(ok,173);
const held=execFileSync(probe,['--held'],{input});
const trace=[];
const clock=sonic3Clock({profile:'sonic3',knuckles:folder.knuckles,tracks:[{label:'FM4',volume:0}],tempo:0},folder,
  {ym:(r,v,p)=>trace.push(p,r,v)});
Object.assign(clock.tracks[4].state,{wait:100,voice:folder.shared.subarray(0,25)});
clock.dispatch(sonic3Effect(headers[0],bank,folder));
let boundary=0;
for(let i=0;i<held.length;i+=3) {
  if(held[i]!==3) continue;
  // Combine direct loader writes and the first IM1 for comparison.
  if(!clock.state.frame && !boundary) { boundary=i+3; continue; }
  clock.tick();
  const expected=Array.from(held.subarray(boundary,i));
  if(clock.state.frame===1) expected.unshift(...held.subarray(0,boundary-3));
  assert.deepEqual(trace,expected,'FM4 mismatch at frame '+clock.state.frame);
  trace.length=0;
  boundary=i+3;
}
assert.equal(clock.effects.size,0);
console.log({ok,writes,restoredFM4:true});

const fx=headers.map(h=>sonic3Effect(h,bank,folder));
fx[0].alternate=fx[1];
function compare(raw,first,second,noise=false) {
  const result=[];
  const tracks=noise?[{label:'PSG3',volume:0}]:[];
  const c=sonic3Clock({profile:'sonic3',knuckles:folder.knuckles,bytes:new Uint8Array(32),tracks,tempo:0},folder,
    {ym:(r,v,p)=>result.push(p,r,v),psg:v=>result.push(2,0,v)});
  if(noise) Object.assign(c.tracks[8].state,{wait:200,noise:0xe5});
  const slots=['FM3','FM4','FM5',null,'PSG1','PSG2','PSG3'];
  const expected=[];
  let loads=0;
  for(let i=0;i<raw.length;i+=3) {
    const p=raw[i],r=raw[i+1],v=raw[i+2];
    if(p!==3){expected.push(p,r,v);continue;}
    if(v){c.dispatch(fx[(loads++?second:first)-51]);continue;}
    c.tick();
    const context=first.toString(16)+' / '+second?.toString(16)+' frame '+c.state.frame;
    assert.deepEqual(result,expected,context);
    assert.equal([...c.effects.keys()].reduce((m,k)=>m|(1<<slots.indexOf(k)),0),r,context);
    result.length=expected.length=0;
  }
  assert.equal(loads,noise?1:2);
  assert.equal(c.effects.size,0);
}
compare(execFileSync(probe,['--noise'],{input}),0x42,undefined,true);
let count=0;
for(const delay of ['1','3','12']) {
  const tests=execFileSync(probe,['--pairs',delay],{input,maxBuffer:32000000});
  let start=0;
  for(let i=0;i<tests.length;i+=3) if(tests[i]===4) {
    compare(tests.subarray(start,i),tests[i+1],tests[i+2]);
    start=i+3;
    count++;
  }
  assert.equal(start,tests.length);
}
assert.equal(count,5190);
console.log({pairs:count,restoredNoise:true});

function hostBatches(mode,a,b) {
  if(mode==='--noise-change') return [[0x42]];
  if(mode==='--change') return [[0x33]];
  if(mode==='--chain') return [
    [[b],[b],[b]],
    [[0x36,0x33,b],[b,0x42,0x33],[0x35,b]],
    [[0xbc,b],[0xab,b],[b,0xbc,0xab]]
  ][a];
  return [[[0x33,b,0x35],[b,0,0x35],[0,0x36,b],[b,b,b]][a]];
}

function checkHost(mode,total) {
  const bytes=execFileSync(probe,[mode],{input,maxBuffer:4000000});
  let start=0,count=0;
  for(let end=0;end<bytes.length;end+=3) {
    if(bytes[end]!==4) continue;
    const a=bytes[end+1],b=bytes[end+2],change=mode==='--change';
    const result=[];
    const noise=mode==='--noise-change';
    const modes=[0,0xe0,0xe1,0xe2,0xe3,0xe4,0xe5,0xe6,0xe7];
    const song={profile:'sonic3',knuckles:folder.knuckles,tracks:change||noise?[{label:noise?'PSG3':'FM4',pc:32768,volume:0,transpose:0}]:[],
      tempo:0,divider:1,global:true,voice:0x17d8,bytes:Uint8Array.of(noise?0xf3:0xef,noise?modes[b%9]:b,0x81,100,0xf2),offset:pc=>pc-32768};
    const c=sonic3Clock(song,folder,{ym:(r,v,p)=>result.push(p,r,v),psg:v=>result.push(2,0,v)});
    if(change) Object.assign(c.tracks[4].state,{wait:a,voice:folder.shared.subarray(0,25)});
    if(noise) Object.assign(c.tracks[8].state,{wait:a,noise:modes[Math.floor(b/9)]});
    const batches=hostBatches(mode,a,b);
    for(let i=start;i<end;i+=3) {
      if(bytes[i]!==3) continue;
      const batch=batches[c.state.frame];
      for(const id of batch??[]) if(id) c.trigger(fx[id-51]);
      c.tick();
      const context=[mode,a,b,c.state.frame].join(' ');
      assert.deepEqual(result,Array.from(bytes.subarray(start,i)),context);
      assert.equal(c.pending.length,0);
      const slots=['FM3','FM4','FM5',null,'PSG1','PSG2','PSG3'];
      assert.equal([...c.effects.keys()].reduce((m,k)=>m|(1<<slots.indexOf(k)),0),bytes[i+1],context);
      result.length=0;
      start=i+3;
    }
    assert.equal(start,end);
    start=end+3;
    count++;
  }
  assert.equal(count,total);
  assert.equal(start,bytes.length);
  console.log(mode,count);
}
checkHost('--change',140);
const requests=folder.knuckles?172:173;
checkHost('--host',requests*4);
checkHost('--noise-change',22*9*9);
checkHost('--chain',requests*3);

if(folder.knuckles) {
  const music=execFileSync(probe,['--staff-roll'],{input});
  assert.deepEqual([...music.subarray(-3)],[9,0x32,0x32]);
  console.log('Host $DC enters the music loader with index $32');

}
const special=execFileSync(probe,['--special'],{input});
const retained=[];
for(const command of [0x29,0xff]) {
  for(let first=0;first<256;first++) {
    [first,0x33,0xdf].forEach((id,slot)=>{
      const action=sonic3HostAction(command,slot,id);
      assert.notEqual(action,'dispatch');
      retained.push(action==='hold'?id:0);
    });
  }
}
assert.deepEqual(special,Buffer.from(retained));
console.log('--special',special.length/3);

const restore=folder.knuckles?220:196;
const windowFrames=restore+135;
const cueInput=remote?Buffer.concat([input,remote]):input;
function checkCue(id,at,offset=0,sfx=0) {
  const ref=execFileSync(probe,['--oneup',id,at,...(sfx?[at+offset,sfx]:[])],{input:cueInput});
  let fade,tempo,phase,command;
  const out=[],expected=[];
  const c=folder.clock(id+128,{ym:(r,v,p)=>out.push(p,r,v),psg:v=>out.push(2,0,v),request:id=>out.push(5,0,id)});
  c.state.accumulator=0;
  for(let i=0;i<ref.length;i+=3) {
    const [p,r,v]=ref.subarray(i,i+3);
    if(p===6) {command=r;fade=v;}
    if(p===7) {phase=r;tempo=v;}
    if(p<3 || p===5) expected.push(p,r,v);
    if(p!==3) continue;
    const n=c.state.frame;
    if(sfx && n===at+offset) c.trigger(fx[sfx-51]);
    if(n===at) assert.ok(c.interrupt());
    c.tick();
    if(n>=Math.min(at,at+offset)) {
      const label='music '+id+' frame '+n+' sfx '+sfx+' offset '+offset;
      const slots=['FM3','FM4','FM5',null,'PSG1','PSG2','PSG3'];
      const mask=[...c.effects.keys()].reduce((m,k)=>m|(1<<slots.indexOf(k)),0);
      assert.equal(mask,r,label+' mask');
      assert.equal(c.pending[0]?.id??0,v,label+' latch');
      assert.deepEqual(out,expected,label+' writes');
      assert.equal(c.active.state.tempo,tempo,label+' tempo');
      assert.equal(c.active.state.accumulator,phase,label+' phase');
      assert.equal(Math.ceil((c.state.fadeFrames??0)/2),fade,label+' fade');
      assert.equal(command,n<at?0:n<at+restore-1?0x29:n===at+restore-1?0xff:0,label+' command');
      assert.equal(!!c.state.oneUp,command!==0,label+' cue');
    }
    expected.length=out.length=0;
  }
  assert.equal(c.state.frame,at+windowFrames);
}
const backgrounds=Array.from(folder.songs.keys(),id=>id-128).filter(id=>id!==42);
if(second) backgrounds.push(0x2e);
for(const id of backgrounds) for(const at of [60,120,180]) checkCue(id,at);
console.log('--oneup',backgrounds.length,'backgrounds × 3 offsets ×',windowFrames,'frames');

const offsets=[-1,restore-1,restore,restore+1,restore+127,restore+128,restore+129];
const effects=fx.filter(effect=>!folder.knuckles || effect.id!==0xdc);
for(const offset of offsets) for(const effect of effects) checkCue(folder.knuckles?9:1,120,offset,effect.id);
console.log('--oneup SFX',effects.length*offsets.length);
for(const id of folder.knuckles?[10,15,31,44,51]:[2,10,15,33,49]) for(const offset of [restore,restore+2,restore+129])
  for(const effect of [0x33,0x36,0x42,0xbc]) checkCue(id,120,offset,effect);
console.log('--oneup additional backgrounds',60);
