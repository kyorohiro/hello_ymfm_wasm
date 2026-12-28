// SPDX-License-Identifier: BSD-3-Clause
import assert from "node:assert/strict";
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {parseSong} from '../docs/synth-smps/driver.js';
import {startClock,startOneUp} from '../docs/synth-smps/clock.js';
import {readDAC,sampleId,musicCommand} from '../docs/synth-smps/dac.js';
import {renderFrame} from '../docs/synth-smps/audio.js';
import {readPSG} from '../docs/synth-smps/psg.js';

const [root,archive,helper,limit='30',repeat='0']=process.argv.slice(2);
const when=Number(limit), gap=Number(repeat), frames=when+gap+360;
assert.ok(Number.isInteger(gap) && gap>=0 && Number.isInteger(frames) && when>1 && frames<=7200);
const driver=readFileSync(root+'/Z80Drv_0925_Final.bin');
const bank=readPSG(driver);
const samples=new Map();
for(const name of readdirSync(root+'/DAC')) {
  const id=sampleId(name);
  if(id) samples.set(id,readFileSync(root+'/DAC/'+name));
}
const drums=readDAC(driver,samples);
const rom=execFileSync('unzip',['-p',archive],{maxBuffer:2**21});
if(rom.length!==1048576) throw Error('Expected a ZIP containing one 1 MiB ROM');
const files=readdirSync(root);
const songs=new Map();
for(const name of files.filter(n=>n.endsWith('.sm2'))) {
  const musicId=musicCommand(driver,name);
  if(!musicId) continue;
  const bytes=readFileSync(root+'/'+name);
  songs.set(musicId,{...parseSong(bytes,name),musicId,psg:bank,dac:drums,initialTL:driver.slice(0,4)});
}
assert.equal(songs.size,31);
const silence={left:new Float32Array(1800),right:new Float32Array(1800)};
const chip={sampleRate:()=>53267,generateStereoView:()=>silence};
let extended=0,bytes=0,maxTailDiff=0,maxRestoreDiff=0,maxPositionDiff=0;
let matched=0,total=0,ended=0;
for(const [id,song] of songs) {
  if(id===0x98) continue;
  const run=spawnSync(helper,[id,frames,song.base,0,0x98,when,...(gap?[0x98,when+gap]:[])].map(String),{
    input:Buffer.concat([driver,rom,song.bytes]),maxBuffer:32*1024*1024});
  assert.equal(run.status,0);
  const ref=[],actual=[],buf=run.stdout;
  const boundary=when+gap+210;
  const expectedDAC=[],actualDAC=[];
  const skipped=new Set();
  let previousIRQ;
  const counts=new Uint16Array(150);
  let refTail=0,tail=0,position=0;
  // Last drum begins 30 IRQs before RESTORE. Stop before BGM drums resume.
  for(let i=0;i<buf.length;i+=9) {
    const f=buf.readUInt16LE(i),p=buf[i+2],r=buf[i+3];
    if(p===3) {
      const stamp=buf.readUInt32LE(i+5);
      if(f>boundary && f<=boundary+120 && stamp-previousIRQ>59659*1.5) skipped.add(f-1);
      previousIRQ=stamp;
    }
    if(f>=boundary-30 && f<boundary+120 && p===0 && r===42) {
      counts[f-boundary+30]++;
      expectedDAC.push(buf[i+4]);
      if(f>=boundary) refTail++;
    }
    if(f>=boundary && f<=frames && p<=2 && r!==42) ref.push([f,p,r,buf[i+4]]);
  }
  let clock;
  function emit(r,v,p) {
    if(clock?.frame>=boundary-30 && clock.frame<boundary+120 && p===0 && r===42) {
      actualDAC.push(v);
      if(clock.frame>=boundary) tail++;
    }
    if(clock?.frame>=boundary && r!==42) actual.push([clock.frame,p,r,v]);
  }
  clock=startClock(song,emit,v=>emit(0,v,2));
  for(let i=1;i<=frames;i++) {
    if(i===when && clock.ended) break;
    if(i===when || i===when+gap) startOneUp(clock,songs.get(0x98));
    const before=actualDAC.length;
    const {left}=renderFrame(clock,chip);
    if(i>=boundary && i<boundary+120 && before<expectedDAC.length) {
      assert.equal(left.length>900,skipped.has(i),'IRQ length mismatch at '+id+' / '+i);
      if(skipped.has(i)) extended++;
    }
    if(i>=boundary-30 && i<boundary+120) {
      const delta=actualDAC.length-before-counts[i-boundary+30];
      position+=delta;
      maxPositionDiff=Math.max(maxPositionDiff,Math.abs(position));
      if(i===boundary) maxRestoreDiff=Math.max(maxRestoreDiff,Math.abs(delta));
    }
  }
  if(clock.frame<when) { ended++; continue; }
  assert.equal(clock.song,song);
  assert.ok(refTail>0 && tail>0);
  assert.equal(actualDAC.length,expectedDAC.length);
  assert.equal(actualDAC.findIndex((v,i)=>v!==expectedDAC[i]),-1);
  bytes+=actualDAC.length;
  maxTailDiff=Math.max(maxTailDiff,Math.abs(tail-refTail));
  const diff=ref.findIndex((row,i)=>row.some((v,j)=>actual[i]?.[j]!==v));
  if(diff<0 && actual.length===ref.length) matched++;
  else console.log(id,diff,ref.length,actual.length,ref[diff],actual[diff]);
  total+=ref.length;
}
console.log({when,gap,matched,total,ended,bytes,extended,maxTailDiff,maxRestoreDiff,maxPositionDiff});
assert.ok(matched>0);
assert.equal(matched+ended,30);
// Bounds only for the measured final-driver matrix. Other IRQs are exploratory.
if((!gap && [2,30,100,180].includes(when)) ||
   (when===30 && [1,210,211,212,213,240,329,330,331].includes(gap))) {
  assert.ok(maxTailDiff<=4 && maxRestoreDiff<=5 && maxPositionDiff<=29,
    'DAC timing regression during 1UP return');
  assert.equal(extended,when===2?2:0);
}
