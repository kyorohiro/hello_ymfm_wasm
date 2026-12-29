// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {sonic3Clock} from '../docs/synth-smps/sonic3_clock.js';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {sonic3Folder} from '../docs/synth-smps/sonic3_folder.js';
import {sfxHeaders} from '../docs/synth-smps/sonic3_sfx.js';
import {effectFrames,sonic3Effect} from '../docs/synth-smps/sonic3_effect.js';
const [root,zip,probe]=process.argv.slice(2);
const folder=await sonic3Folder(readdirSync(root,{recursive:true}).map(name=>[
  name.replaceAll('\\','/'),{arrayBuffer:()=>readFileSync(join(root,name))}
]));
const input=execFileSync('unzip',['-p',zip],{maxBuffer:2097152});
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
const clock=sonic3Clock({profile:'sonic3',tracks:[{label:'FM4',volume:0}],tempo:0},folder,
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
  const c=sonic3Clock({profile:'sonic3',bytes:new Uint8Array(32),tracks,tempo:0},folder,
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

function checkHost(mode,total) {
  const bytes=execFileSync(probe,[mode],{input,maxBuffer:4000000});
  let start=0,count=0;
  for(let end=0;end<bytes.length;end+=3) {
    if(bytes[end]!==4) continue;
    const a=bytes[end+1],b=bytes[end+2],change=mode==='--change';
    const result=[];
    const song={profile:'sonic3',tracks:change?[{label:'FM4',pc:32768,volume:0,transpose:0}]:[],
      tempo:0,divider:1,global:true,voice:0x17d8,bytes:Uint8Array.of(0xef,b,0x81,100,0xf2),offset:pc=>pc-32768};
    const c=sonic3Clock(song,folder,{ym:(r,v,p)=>result.push(p,r,v),psg:v=>result.push(2,0,v)});
    if(change) Object.assign(c.tracks[4].state,{wait:a,voice:folder.shared.subarray(0,25)});
    const requests=change?[0x33]:[[0x33,b,0x35],[b,0,0x35],[0,0x36,b],[b,b,b]][a];
    for(const id of requests) if(id) c.trigger(fx[id-51]);
    for(let i=start;i<end;i+=3) {
      if(bytes[i]!==3) continue;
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
checkHost('--host',692);
