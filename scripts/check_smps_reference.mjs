// SPDX-License-Identifier: BSD-3-Clause
import assert from "node:assert/strict";
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {parseSong} from '../docs/synth-smps/driver.js';
import {startClock,advance} from '../docs/synth-smps/clock.js';
import {readPSG} from '../docs/synth-smps/psg.js';

const [root,archive,helper,limit='600']=process.argv.slice(2);
const frames=Number(limit);
assert.ok(Number.isInteger(frames) && frames>0 && frames<=7200);
const driver=readFileSync(root+'/Z80Drv_0925_Final.bin');
const bank=readPSG(driver);
const rom=execFileSync('unzip',['-p',archive],{maxBuffer:2**21});
if(rom.length!==1048576) throw Error('Expected a ZIP containing one 1 MiB ROM');
const files=readdirSync(root);
function trace() {
  const registers=new Uint8Array(512), keys=[],psg=[],pitch=[],levels=[],gate=[];
  function write(frame,port,reg,v) {
    if(port===2) {
      if(frame>1) psg.push([frame,v]);
      return;
    }
    if(frame>1) {
      if(reg>=160 && reg<=166) pitch.push([frame,port,reg,v]);
      if(reg>=64 && reg<=79) levels.push([frame,port,reg,v]);
      if(reg===40) gate.push([frame,v]);
    }
    registers[port*256+reg]=v;
    if(reg!==40 || !(v&240)) return;
    const ch=v&7, base=(ch>=4?256:0)+(ch&3);
    keys.push([frame,ch,registers[base+164],registers[base+160],
      ...[64,68,72,76].map(r=>registers[base+r]&127),registers[base+180]]);
  }
  return {keys,psg,pitch,levels,gate,write};
}
const totals={keys:0,pitch:0,levels:0,gate:0,psg:0};
let failures=0;
for(let i=0;i<31;i++) {
  const entry=driver[0x11f5+i], prefix=(entry&128?'2-':'1-')+(entry&31).toString(16).toUpperCase().padStart(2,'0');
  const name=files.find(f=>f.startsWith(prefix)&&f.endsWith('.sm2'));
  assert.ok(name, 'Missing SM2 for '+prefix);
  const bytes=readFileSync(root+'/'+name);
  const song=parseSong(bytes,name);
  const result=spawnSync(helper,[String(i+129),limit,String(song.base)],{input:Buffer.concat([driver,rom,bytes]),maxBuffer:32*1024*1024});
  assert.equal(result.status,0,prefix+' reference run failed: '+(result.error ?? result.status));
  const ref=trace(),actual=trace(),buf=result.stdout;
  for(let j=0;j<buf.length;j+=6) {
    const frame=buf.readUInt16LE(j);
    if(frame>0 && frame<=frames) ref.write(frame,buf[j+2],buf[j+3],buf[j+4]);
  }
  song.initialTL=driver.slice(0,4); song.psg=bank;
  const clock=startClock(song,(r,v,p)=>actual.write(clock.frame,p,r,v),v=>actual.write(clock.frame,2,0,v));
  while(!clock.ended && clock.frame<frames) advance(clock);
  for(const field of Object.keys(totals)) {
    const expected=ref[field].filter(e=>e[0]<=clock.frame);
    const got=actual[field];
    totals[field]+=expected.length;
    if(JSON.stringify(expected)!==JSON.stringify(got)) {
      const j=expected.findIndex((e,k)=>String(e)!==String(got[k]));
      console.log(prefix,field,expected.length,got.length,'first frame',expected[j]?.[0] ?? got[expected.length]?.[0]);
      failures++;
    }
  }
}
console.log({frames,totals,failures});
if(failures) process.exitCode=1;
