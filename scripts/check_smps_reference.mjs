// SPDX-License-Identifier: BSD-3-Clause
import assert from "node:assert/strict";
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {parseSong} from '../docs/synth-smps/driver.js';
import {startClock,advance} from '../docs/synth-smps/clock.js';
import {readDAC,sampleId,dacCycles} from '../docs/synth-smps/dac.js';
import {readPSG} from '../docs/synth-smps/psg.js';

const [root,archive,helper,limit='600']=process.argv.slice(2);
const frames=Number(limit);
assert.ok(Number.isInteger(frames) && frames>0 && frames<=7200);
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
const dac={hits:0,complete:0,partial:0,bytes:0,continuous:0,interrupted:0,
  minOnset:Infinity,maxOnset:0,minPause:Infinity,maxPause:0};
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
  song.initialTL=driver.slice(0,4); song.psg=bank; song.dac=drums;
  let clock;
  clock=startClock(song,(r,v,p)=>actual.write(clock?.frame??0,p,r,v),v=>actual.write(clock.frame,2,0,v));
  const expectedHits=[],hits=[],enable=[];
  const track=clock.tracks.find(t=>t.label==='DAC');
  while(!clock.ended && clock.frame<frames) {
    advance(clock);
    if(clock.dac && track.lastFrame===clock.frame && track.last.op<0xe0 && track.event>128)
      expectedHits.push([clock.frame,clock.dac.event]);
  }

  // Compare the transmitted prefix of each hit. Retriggers can cut a sample short.
  let irq=0,sample,index=0,previous=0,previousFrame=0;
  function finishHit() {
    if(!sample) return;
    assert.ok(index>0,prefix+' silent DAC hit');
    if(index===sample.pcm.length) dac.complete++;
    else dac.partial++;
  }
  assert.equal(buf.length%9,0,'Rebuild the Z80 helper');
  for(let j=0;j<buf.length;j+=9) {
    const frame=buf.readUInt16LE(j), port=buf[j+2],reg=buf[j+3],v=buf[j+4],stamp=buf.readUInt32LE(j+5);
    if(!frame || frame>clock.frame) continue;
    if(port===3) irq=stamp;
    else if(port===4) {
      finishHit();
      hits.push([frame,v]);
      sample=drums.get(v);
      assert.ok(sample);
      index=0;
      dac.hits++;
    } else if(port===0 && reg===0x2a && sample) {
      if(v!==sample.pcm[index]) throw Error(prefix+' DAC mismatch at IRQ '+frame+' byte '+index);
      if(!index) {
        dac.minOnset=Math.min(dac.minOnset,stamp-irq);
        dac.maxOnset=Math.max(dac.maxOnset,stamp-irq);
      } else {
        const extra=stamp-previous-dacCycles(sample.delay);
        if(previousFrame===frame) {
          if(extra) throw Error(prefix+' unexpected DAC interval at IRQ '+frame+' delta '+extra);
          dac.continuous++;
        } else {
          dac.interrupted++;
          dac.minPause=Math.min(dac.minPause,extra);
          dac.maxPause=Math.max(dac.maxPause,extra);
        }
      }
      previous=stamp;
      previousFrame=frame;
      index++;
      dac.bytes++;
    } else if(port===0 && reg===0x2b) enable.push([frame,v]);
    else ref.write(frame,port,reg,v);
  }
  finishHit();
  assert.equal(enable[0]?.[1],clock.dac?128:0,prefix+' initial DAC mode');
  if(JSON.stringify(hits)!==JSON.stringify(expectedHits)) throw Error(prefix+' DAC trigger mismatch');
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
console.log({frames,totals,dac,failures});
if(failures) process.exitCode=1;
