// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {sonic3Clock} from '../docs/synth-smps/sonic3_clock.js';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {sonic3Folder} from '../docs/synth-smps/sonic3_folder.js';
import {sfxHeaders} from '../docs/synth-smps/sonic3_sfx.js';
import {effectFrames} from '../docs/synth-smps/sonic3_effect.js';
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
clock.trigger(effectFrames(headers[0],bank,folder));
let boundary=0;
for(let i=0;i<held.length;i+=3) {
  if(held[i]!==3) continue;
  // The preview sends loader writes at the start of its first IM1 frame.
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
