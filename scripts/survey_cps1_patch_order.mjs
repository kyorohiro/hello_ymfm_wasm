// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {Ym2612VGM} from '../docs/js/ym2612vgm.js';
import {inspectSong} from '../docs/synth-cps1/vgm.js';
import {observePatchOrder,patchTiming} from './cps1_patch_order.mjs';

const files=process.argv.slice(2);
if(!files.length) throw Error('Usage: node scripts/survey_cps1_patch_order.mjs song.vgz ...');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const hashes=[], counts={known:0,programmed:0,grouped:0,complete:0,shapeOrdered:0,tlLast:0,byRegister:0,bySlot:0};
const pitch={}, signatures=new Map(), full=new Map(), orders=new Map();
const target='31117bba69f8ebf5d1990f5104b51170a0359db77cd75cba4803db71217f650a';
let ref;
const timing=patchTiming();
function add(map,key,sha,row){
  if(key===null) return;
  if(!map.has(key)) map.set(key,{count:0,files:new Set(),channels:new Set(),kf:{}});
  const x=map.get(key);
  x.count++;
  x.files.add(sha);
  x.channels.add(row.channel);
  x.kf[row.kf]=(x.kf[row.kf]??0)+1;
}
for(const file of files){
  const input=readFileSync(file);
  const bytes=input[0]===31 && input[1]===139?gunzipSync(input):input;
  inspectSong(bytes);
  const sha=hash(bytes);
  hashes.push(sha);
  const observe=observePatchOrder(row=>{
    counts.known++;
    add(signatures,row.signature,sha,row);
    add(full,row.full,sha,row);
    if(sha===target && row.channel===8 && row.time===1879721) ref=row;
    if(!row.programmed) return;
    counts.programmed++;
    timing.add(row);
    for(const k of ['grouped','complete','shapeOrdered','tlLast','byRegister','bySlot']){
      if(row[k]) counts[k]++;
    }
    const key=row.pitch.length>2?'multiple':row.pitch.map(a=>a===40?'KC':'KF').join('-')||'none';
    pitch[key]=(pitch[key]??0)+1;
    const order=row.writes.map(a=>a.toString(16)).join(' ');
    orders.set(order,(orders.get(order)??0)+1);
  });
  const parser=new Ym2612VGM(bytes);
  let time=0;
  while(!parser.ended){
    const e=parser.step();
    if(e.type==='wait') time+=e.samples;
    if(e.type==='ym2151-write') observe(e.register,e.value,time);
  }
}
function describe(map,key){
  const group=map.get(key);
  return {groups:map.size,variable:[...map.values()].filter(x=>Object.keys(x.kf).length>1).length,
    reference:group && {count:group.count,files:group.files.size,channels:[...group.channels].sort(),kf:group.kf}};
}
console.log(JSON.stringify({files:files.length,corpusSha256:hash(hashes.sort().join('\n')),counts,pitch,...timing.report(),
  shape:describe(signatures,ref?.signature),full:describe(full,ref?.full),
  orders:[...orders].sort((a,b)=>b[1]-a[1]).slice(0,4)}));
