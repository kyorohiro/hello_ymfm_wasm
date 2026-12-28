// SPDX-License-Identifier: BSD-3-Clause
import assert from "node:assert/strict";
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {parseSong} from '../docs/synth-smps/driver.js';
import {startClock,advance} from '../docs/synth-smps/clock.js';
import {readDAC,sampleId,dacCycles,renderDAC} from '../docs/synth-smps/dac.js';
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
  const shared=[],ordered=[],startup=[];
  const registers=new Uint8Array(512), keys=[],psg=[],pitch=[],levels=[],gate=[];
  function write(frame,port,reg,v) {
    if(port===2 || reg!==0x2a) (frame>1?ordered:startup).push([frame||1,port,reg,v]);
    // Include startup on IRQ 1, even though JS initializes before advance().
    const gate6=port===0 && reg===0x28 && (v&7)===6;
    if(gate6 || (port===0 && reg===0x2b) ||
       (port===1 && (reg&3)===2 && reg>=0x30 && reg<=0xb6))
      shared.push([frame || 1,reg,v]);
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
  return {keys,psg,pitch,levels,gate,shared,ordered,startup,write};
}
const totals={keys:0,pitch:0,levels:0,gate:0,psg:0,shared:0,ordered:0,startup:0};
const dac={hits:0,complete:0,partial:0,bytes:0,continuous:0,interrupted:0,
  minOnset:Infinity,maxOnset:0,minPause:Infinity,maxPause:0};
// Track absolute errors per hit so long and short hits cannot cancel.
const metrics=()=>({count:0,baseline:0,estimated:0});
const timing=()=>({onset:metrics(),pause:metrics(),length:metrics()});
const groups={fit:timing(),heldOut:timing()};
function measure(metric,value,baseline,estimated) {
  metric.count++;
  metric.baseline+=Math.abs(value-baseline);
  metric.estimated+=Math.abs(value-estimated);
}
const rate=53267;
const silence=new Float32Array(Math.ceil(rate/60));
const view={left:silence,right:silence};
const sink={generateStereoView:()=>view};
let failures=0,restores=0;
const entries=Array.from({length:31},(_,i)=>{
  const entry=driver[0x11f5+i], prefix=(entry&128?'2-':'1-')+(entry&31).toString(16).toUpperCase().padStart(2,'0');
  const name=files.find(f=>f.startsWith(prefix)&&f.endsWith('.sm2'));
  assert.ok(name, 'Missing SM2 for '+prefix);
  const bytes=readFileSync(root+'/'+name);
  const song=parseSong(bytes,name);
  return {prefix,bytes,song};
});
for(const [i,{prefix,bytes,song}] of entries.entries()) {
  function capture(duration,previous=0) {
    const args=[i+129,duration,song.base,previous].map(String);
    const result=spawnSync(helper,args,{input:Buffer.concat([driver,rom,bytes]),maxBuffer:32*1024*1024});
    assert.equal(result.status,0,prefix+' reference run failed: '+(result.error ?? result.status));
    assert.equal(result.stdout.length%9,0,'Rebuild the Z80 helper');
    return result.stdout;
  }
  const ref=trace(),actual=trace(),buf=capture(frames);
  song.initialTL=driver.slice(0,4); song.psg=bank; song.dac=drums;
  let clock;
  clock=startClock(song,(r,v,p)=>actual.write(clock?.frame??0,p,r,v),v=>actual.write(clock?.frame??0,2,0,v));
  const group=i%2 ? groups.heldOut : groups.fit;
  const expectedHits=[],hits=[],lengths=[],pauses=[];
  let nominal;
  const track=clock.tracks.find(t=>t.label==='DAC');
  while(!clock.ended && clock.frame<frames) {
    advance(clock);
    const d=clock.dac;
    if(!d) continue;
    pauses[clock.frame]=d.pauseCycles;
    if(track.lastFrame===clock.frame && track.last.op<0xe0 && track.event>128) {
      expectedHits.push([clock.frame,d.event]);
      nominal={...d,write:()=>{},pauseCycles:0,out:null};
    }
    if(nominal) {
      const n=Math.round(clock.frame*rate/60)-Math.round((clock.frame-1)*rate/60);
      if(nominal.active) renderDAC(nominal,sink,n,rate);
      if(d.active) renderDAC(d,sink,n,rate);
      lengths[expectedHits.length-1]=[nominal.index,d.index];
    }
  }

  // Compare the transmitted prefix of each hit. Retriggers can cut a sample short.
  let irq=0,sample,index=0,previous=0,previousFrame=0;
  function finishHit() {
    if(!sample) return;
    // A short capture can end between the lookup and its first write.
    assert.ok(index>0 || hits.at(-1)[0]===frames,prefix+' silent DAC hit');
    const length=lengths[hits.length-1];
    assert.ok(length,prefix+' unexpected hit');
    measure(group.length,index,...length);
    if(index===sample.pcm.length) dac.complete++;
    else dac.partial++;
  }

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
        if(frame>1) measure(group.onset,stamp-irq,0,pauses[frame]);
        dac.minOnset=Math.min(dac.minOnset,stamp-irq);
        dac.maxOnset=Math.max(dac.maxOnset,stamp-irq);
      } else {
        const extra=stamp-previous-dacCycles(sample.delay);
        if(previousFrame===frame) {
          if(extra) throw Error(prefix+' unexpected DAC interval at IRQ '+frame+' delta '+extra);
          dac.continuous++;
        } else {
          measure(group.pause,extra,0,pauses[frame]);
          dac.interrupted++;
          dac.minPause=Math.min(dac.minPause,extra);
          dac.maxPause=Math.max(dac.maxPause,extra);
        }
      }
      previous=stamp;
      previousFrame=frame;
      index++;
      dac.bytes++;
    } else ref.write(frame,port,reg,v);
  }
  finishHit();

  if(JSON.stringify(hits)!==JSON.stringify(expectedHits)) throw Error(prefix+' DAC trigger mismatch');
  if(clock.restore) {
    // Preload each other command before the restoring jingle. Only compare
    // $2B here, since resuming a song also reloads its voices and pan.
    for(let prior=0;prior<31;prior++) {
      if(prior===i) continue;
      const pair=capture(clock.frame,prior+129),modes=[];
      for(let j=0;j<pair.length;j+=9) {
        const frame=pair.readUInt16LE(j);
        if(frame && frame<=clock.frame && pair[j+2]===0 && pair[j+3]===0x2b)
          modes.push([frame,pair[j+4]]);
      }
      const {prefix:tag,song:previous}=entries[prior];
      const previousDAC=!previous.tracks.some(t=>t.label==='FM6');
      const writes=[];
      let replay;
      replay=startClock(song,(reg,value,port)=>{
        if(!port && reg===0x2b) writes.push([replay?.frame || 1,value]);
      },null,{previousDAC});
      while(!replay.ended && replay.frame<clock.frame) advance(replay);
      assert.deepEqual(writes,modes,'DAC restoration after '+tag);
      restores++;
    }
  }
  for(const field of Object.keys(totals)) {
    const expected=ref[field].filter(e=>e[0]<=clock.frame);
    const got=actual[field];
    totals[field]+=expected.length;
    if(JSON.stringify(expected)!==JSON.stringify(got)) {
      const j=expected.findIndex((e,k)=>String(e)!==String(got[k]));
      console.log(prefix,field,expected[j]?.slice(0,3),got[j]?.slice(0,3),expected.length,got.length,'first frame',expected[j]?.[0] ?? got[expected.length]?.[0]);
      failures++;
    }
  }
}
console.log({frames,totals,dac,restores,failures});
for(const [name,group] of Object.entries(groups)) {
  console.log(name,group);
  for(const metric of Object.values(group))
    if(frames===7200) assert.ok(metric.estimated<metric.baseline,'Timing regression in '+name);
}
if(failures) process.exitCode=1;
