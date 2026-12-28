// SPDX-License-Identifier: BSD-3-Clause
import assert from "node:assert/strict";
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {parseSong} from '../docs/synth-smps/driver.js';
import {startClock,advance,startOneUp} from '../docs/synth-smps/clock.js';
import {readDAC,sampleId,musicCommand} from '../docs/synth-smps/dac.js';
import {readPSG} from '../docs/synth-smps/psg.js';

const [root,archive,helper,limit='30']=process.argv.slice(2);
const when=Number(limit), frames=when+360;
assert.ok(Number.isInteger(frames) && when>1 && frames<=7200);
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
let matched=0,total=0,ended=0;
for(const [id,song] of songs) {
  if(id===0x98) continue;
  const run=spawnSync(helper,[id,frames,song.base,0,0x98,when].map(String),{
    input:Buffer.concat([driver,rom,song.bytes]),maxBuffer:32*1024*1024});
  assert.equal(run.status,0);
  const ref=[],actual=[],buf=run.stdout;
  const boundary=when+210;
  for(let i=0;i<buf.length;i+=9) {
    const f=buf.readUInt16LE(i),p=buf[i+2],r=buf[i+3];
    if(f>=boundary && f<=frames && p<=2 && r!==42) ref.push([f,p,r,buf[i+4]]);
  }
  let clock;
  function emit(r,v,p) {
    if(clock?.frame>=boundary && r!==42) actual.push([clock.frame,p,r,v]);
  }
  clock=startClock(song,emit,v=>emit(0,v,2));
  for(let i=1;i<=frames;i++) {
    if(i===when && clock.ended) break;
    if(i===when) startOneUp(clock,songs.get(0x98));
    advance(clock);
  }
  if(clock.frame<when) { ended++; continue; }
  assert.equal(clock.song,song);
  const diff=ref.findIndex((row,i)=>row.some((v,j)=>actual[i]?.[j]!==v));
  if(diff<0 && actual.length===ref.length) matched++;
  else console.log(id,diff,ref.length,actual.length,ref[diff],actual[diff]);
  total+=ref.length;
}
console.log({when,matched,total,ended});
assert.ok(matched>0);
assert.equal(matched+ended,30);
