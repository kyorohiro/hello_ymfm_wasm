// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {inspectSong} from '../docs/synth-cps1/vgm.js';
import {observeGlides,predictGlide} from './cps1_glide.mjs';

const files=process.argv.slice(2);
if(!files.length) throw Error('Usage: node scripts/survey_cps1_glides.mjs song.vgz ...');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const hashes=[], examples=[];
function group(){
  return {count:0,up:0,crossKC:0,paired:0,nonzeroLow:0,integer:0,fractional:0,chip:0,hold:0,
    rawInteger:0,rawFractional:0,within44:0,fixed706:0,joint:0,rawOnly:0,chipOnly:0,gaps:[],steps:{}};
}
const all=group(), wide=group(), steady=group();
function score(g,points,p){
  g.count++;
  const span=points[4].pitch-points[0].pitch;
  if(span>0) g.up++;
  if(points.some(v=>v.key!==points[0].key)) g.crossKC++;
  if(points.every(v=>v.paired)) g.paired++;
  if(points.some(v=>v.pitch&3)) g.nonzeroLow++;
  for(let i=1;i<9;i++) g.gaps.push(points[i].time-points[i-1].time);
  g.steps[span]=(g.steps[span]??0)+1;
  for(const name of ['integer','fractional','chip','hold']){
    if(p[name].every((v,i)=>(v>>2)===(points[5+i].pitch>>2))) g[name]++;
  }
  const exact=p.integer.every((v,i)=>v===points[5+i].pitch);
  const chip=p.chip.every((v,i)=>(v>>2)===(points[5+i].pitch>>2));
  if(exact) g.rawInteger++;
  if(exact && !chip) g.rawOnly++;
  if(chip && !exact) g.chipOnly++;
  if(points.slice(5).every((v,i)=>Math.abs(v.time-points[4].time-706*(i+1))<=44)){
    g.fixed706++;
    if(exact) g.joint++;
  }
  if(p.fractional.every((v,i)=>v===points[5+i].pitch)) g.rawFractional++;
  if(p.time.every((v,i)=>Math.abs(v-points[5+i].time)<=44)) g.within44++;
}
for(const file of files){
  const input=readFileSync(file);
  const bytes=input[0]===31 && input[1]===139?gunzipSync(input):input;
  inspectSong(bytes);
  const sha=hash(bytes);
  hashes.push(sha);
  const observe=observeGlides(({start,channel,points})=>{
    const p=predictGlide(points.slice(0,5));
    score(all,points,p);
    const span=points[4].pitch-points[0].pitch;
    if(Math.abs(span)<256) return;
    score(wide,points,p);
    if(points.slice(1,5).some((v,i)=>Math.abs(v.pitch-points[0].pitch-(i+1)*span/4)>1)) return;
    score(steady,points,p);
    if(examples.length<5 && p.integer.every((v,i)=>v===points[5+i].pitch)) examples.push({sha,start,channel,span,from:points[0].time,to:points[8].time});
  });
  const parser=new Ym2612VGM(bytes);
  let time=0;
  while(!parser.ended){
    const e=parser.step();
    if(e.type==='wait') time+=e.samples;
    if(e.type==='ym2151-write') observe(e.register,e.value,time);
  }
}
for(const g of [all,wide,steady]){
  g.gaps.sort((a,b)=>a-b);
  g.gaps=[.1,.5,.9].map(q=>g.gaps[Math.floor(q*(g.gaps.length-1))]??null);
  g.steps=Object.entries(g.steps).sort((a,b)=>b[1]-a[1]).slice(0,5);
}
console.log(JSON.stringify({files:files.length,corpusSha256:hash(hashes.sort().join('\n')),all,wide,steady,examples}));
