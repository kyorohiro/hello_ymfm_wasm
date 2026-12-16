// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {inspectSong} from '../docs/synth-cps1/vgm.js';
import {observeLevels,forecast} from './cps1_tl_model.mjs';

const files=process.argv.slice(2);
if(!files.length) throw Error('Usage: node scripts/survey_cps1_tl.mjs song.vgz ...');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const hashes=[], examples=[];
const totals=()=>({changed:0,maxWrites:0,maxChanges:0,fourTurns:0,eligible:0,hold:0,repeat:0,triangleCandidates:0,triangle:0,sine:0});
const roles={carrier:totals(),modulator:totals()};
for(const file of files){
  const input=readFileSync(file);
  const bytes=input[0]===31 && input[1]===139?gunzipSync(input):input;
  inspectSong(bytes);
  const sha=hash(bytes);
  hashes.push(sha);
  const observe=observeLevels(({reg,channel,start,algorithm,role,writes,values,times,turns})=>{
    const r=roles[role];
    r.maxWrites=Math.max(r.maxWrites,writes);
    r.maxChanges=Math.max(r.maxChanges,times.length);
    if(!times.length) return;
    r.changed++;
    if(turns>=4) r.fourTurns++;
    if(times.length<16) return;
    r.eligible++;
    const p=forecast(values);
    if(p.triangle) r.triangleCandidates++;
    const exact={};
    for(const [name,expected] of Object.entries(p)){
      exact[name]=expected.filter((v,i)=>v===values[i+9]).length;
      r[name]+=exact[name];
    }
    if(p.triangle){
      const intervals=times.slice(1,16).map((t,i)=>t-times[i]);
      examples.push({sha,reg,channel,start,algorithm,role,turns,exact,
        minGap:Math.min(...intervals),maxGap:Math.max(...intervals)});
    }
  });
  const parser=new Ym2612VGM(bytes);
  let time=0;
  while(!parser.ended){
    const e=parser.step();
    if(e.type==='wait') time+=e.samples;
    if(e.type==='ym2151-write') observe(e.register,e.value,time);
  }
  observe(null,null,time);
}
console.log(JSON.stringify({files:files.length,corpusSha256:hash(hashes.sort().join('\n')),roles,examples},null,2));
