// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {inspectSong} from '../docs/synth-cps1/vgm.js';
import {observeArticulation,nextBoundary} from './cps1_articulation.mjs';

const files=process.argv.slice(2);
if(!files.length) throw Error('Usage: node scripts/survey_cps1_articulation.mjs song.vgz ...');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const hashes=[], examples=[];
const totals={runs:0,unkeyed:0,continuous:0,off:0,rekeyed:0,onWithin900AfterOff:0,nonzeroOnly:0,stable:0,shortened:0,aligned:0,up:0,down:0};
const landing={known:0,attack:0,whole:0,stepBack:0,exceptions:[]};
const release={inRunFull:0,inRunMultiple:0,inRunShort:0,inRunShortAligned:0,
  eligible:0,full:0,multiple:0,shortOnly:0,otherOnly:0,noAdjacent:0,censored:0};
for(const file of files){
  const input=readFileSync(file);
  const bytes=input[0]===31 && input[1]===139?gunzipSync(input):input;
  inspectSong(bytes);
  const sha=hash(bytes);
  hashes.push(sha);
  const observe=observeArticulation(({first,end,last,fullAfterOff,step,steps,shortened,keys,offs,stable})=>{
    totals.runs++;
    if(!first.mask){totals.unkeyed++;return;}
    if(keys){
      totals[offs?'off':'nonzeroOnly']++;
      if(offs && keys>offs) totals.rekeyed++;
      if(offs && !end.mask && end.nextOn-end.time<=900) totals.onWithin900AfterOff++;
      if(offs===1 && keys===1){
        if(fullAfterOff) release.inRunFull++;
        if(fullAfterOff>=2) release.inRunMultiple++;
        if(shortened){
          release.inRunShort++;
          if(first.attackPitch!==undefined && nextBoundary(last.pitch,step,first.attackPitch)===end.pitch)
            release.inRunShortAligned++;
        }
      }
      return;
    }
    totals.continuous++;
    if(stable<1412) return;
    totals.stable++;
    totals[step>0?'up':'down']++;
    if(shortened) totals.shortened++;
    if(end.pitch%256===0) totals.aligned++;
    if(first.attackPitch!==undefined){
      landing.known++;
      if(nextBoundary(last.pitch,step,first.attackPitch)===end.pitch) landing.attack++;
      else if(landing.exceptions.length<4) landing.exceptions.push({sha,channel:first.channel,time:end.time});
      if(nextBoundary(last.pitch,step)===end.pitch) landing.whole++;
      if(nextBoundary(last.pitch,step,first.pitch-step)===end.pitch) landing.stepBack++;
    }
    if(examples.length<4) examples.push({sha,channel:first.channel,from:first.time,to:end.time,step,steps,shortened,stable});
  },({full,shortened,other,observed})=>{
    if(observed<900){release.censored++;return;}
    release.eligible++;
    if(full){
      release.full++;
      if(full>=2) release.multiple++;
    }else if(shortened) release.shortOnly++;
    else if(other) release.otherOnly++;
    else release.noAdjacent++;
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
console.log(JSON.stringify({files:files.length,corpusSha256:hash(hashes.sort().join('\n')),totals,landing,release,examples}));
