// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {inspectSong} from '../docs/synth-cps1/vgm.js';
import {observeAttackRamps} from './cps1_attack_ramp.mjs';

const files=process.argv.slice(2);
if(!files.length) throw Error('Usage: node scripts/survey_cps1_attack_ramp.mjs song.vgz ...');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const hashes=[], examples=[];
const buckets=[[0,900],[8,900],[44,900],[44,44100]].map(([gap,startGap])=>({gap,startGap,groups:{},files:new Set(),total:0,same:0,zero:0}));
for(const file of files){
  const input=readFileSync(file);
  const bytes=input[0]===31 && input[1]===139?gunzipSync(input):input;
  inspectSong(bytes);
  const sha=hash(bytes);
  hashes.push(sha);
  const observers=buckets.map(bucket=>observeAttackRamps(run=>{
    const {groups,gap,startGap}=bucket;
    bucket.files.add(sha);
    bucket.total++;
    if(run.attackKF===run.endKF) bucket.same++;
    if(!run.endKF) bucket.zero++;
    const name=[run.full<5?'short':'long',run.patch?'patch':'noPatch',
      run.inherited?'inherited':'written'].join('-');
    const counts=groups[name]??={total:0,same:0};
    counts.total++;
    if(run.attackKF===run.endKF) counts.same++;
    else if(gap===44 && examples.length<12) examples.push({sha,startGap,...run});
  },bucket.gap,bucket.startGap));
  const parser=new Ym2612VGM(bytes);
  let time=0;
  while(!parser.ended){
    const e=parser.step();
    if(e.type==='wait') time+=e.samples;
    if(e.type==='ym2151-write') for(const observe of observers) observe(e.register,e.value,time);
  }
  for(const observe of observers) observe(null,null,time);
}
for(const b of buckets) b.files=b.files.size;
console.log(JSON.stringify({files:files.length,corpusSha256:hash(hashes.sort().join('\n')),buckets,examples}));
