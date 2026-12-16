// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {inspectSong} from '../docs/synth-cps1/vgm.js';
import {pitchWindows,predict} from './cps1_pitch_model.mjs';

const files=process.argv.slice(2);
if(!files.length) throw Error('Usage: node scripts/survey_cps1_pitch.mjs song.vgz ...');
const hashes=[], predictions=new Map();
const summary={windows:0,variable:0,matched:0,filesMatched:0,rates:{},examples:[]};
const models=['triangle','grid','floor','truncate','sine','line'];
function counters(){
  return Object.fromEntries(models.map(name=>[name,{absolute:0,rawExact:0,chipExact:0,withinOne:0,allWithinOne:0}]));
}
const all=counters(), matched=counters();
function measure(group,p,values){
  for(const name of models){
    const stats=group[name];
    let max=0;
    for(let i=48;i<64;i++){
      const diff=Math.abs(p[name][i]-values[i]);
      stats.absolute+=diff;
      if(!diff) stats.rawExact++;
      const chip=Math.abs((p[name][i]>>2)-(values[i]>>2));
      max=Math.max(chip,max);
      if(!chip) stats.chipExact++;
      if(chip<=1) stats.withinOne++;
    }
    if(max<=1) stats.allWithinOne++;
  }
}
for(const file of files){
  const input=readFileSync(file);
  const bytes=input[0]===31 && input[1]===139?gunzipSync(input):input;
  const hash=createHash('sha256').update(bytes).digest('hex');
  hashes.push(hash);
  inspectSong(bytes);
  const parser=new Ym2612VGM(bytes);
  let time=0, found=false;
  const observe=pitchWindows(({gate,start,last,channel,values})=>{
    summary.windows++;
    const key=values.slice(0,48).join(',');
    if(!predictions.has(key)) predictions.set(key,predict(values));
    const p=predictions.get(key);
    if(!p) return;
    summary.variable++;
    measure(all,p,values);
    // Select only by training error and depth. The suffix cannot affect eligibility.
    if(p.depth<8 || p.triangle.slice(0,48).some((v,i)=>Math.abs(v-values[i])>2)) return;
    measure(matched,p,values);
    summary.matched++;
    summary.rates[p.rate]=(summary.rates[p.rate]??0)+1;
    if(!found && summary.examples.length<4){
      const {center,depth,phase,rate}=p;
      const results=counters();
      measure(results,p,values);
      summary.examples.push({hash,channel,gate,start,last,center,depth,phase,rate,results:results.triangle});
    }
    found=true;
  });
  while(!parser.ended){
    const e=parser.step();
    if(e.type==='wait') time+=e.samples;
    if(e.type==='ym2151-write') observe(e.register,e.value,time);
  }
  if(found) summary.filesMatched++;
}
console.log(JSON.stringify({files:files.length,corpusSha256:createHash('sha256').update(hashes.sort().join('\n')).digest('hex'),
  ...summary,all,selected:matched},null,2));
