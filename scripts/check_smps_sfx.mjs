// SPDX-License-Identifier: BSD-3-Clause
// Optional local verification. Only print aggregate counts.
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {parseEffect,effectBank} from '../docs/synth-smps/sfx.js';
import {reachable} from '../docs/synth-smps/instructions.js';
import {readZipEntries} from '../docs/vgm_analyzer/zip_reader.js';
import {crc32} from '../docs/vgm_analyzer/stored_zip.js';

const [, ,folder,path]=process.argv;
if(!folder) throw Error('Pass SFX_Final and optionally a local final ROM or single-ROM ZIP.');
let rom;
if(path) {
  rom=await readFile(path);
  if(/\.zip$/i.test(path)) {
    const entries=await readZipEntries(rom,crc32);
    assert.equal(entries.length,1);
    rom=await entries[0].read();
  }
  assert.equal(rom.length,1048576);
}
const files=(await readdir(folder)).filter(n=>/^[a-f][\da-f]\.sfx$/i.test(n));
assert.equal(files.length,81);
const effects=await Promise.all(files.map(async name=>parseEffect(await readFile(join(folder,name)),name)));
const bank=effectBank(effects);
const totals={effects:effects.length,romMatches:0,tracks:0,externalEntries:0,externalBanks:0,slots:{},ends:0};
for(const effect of effects) {
  if(rom) {
    const ptr=0xfee91+2*(parseInt(effect.name,16)-160);
    assert.equal(effect.base,rom[ptr]|rom[ptr+1]<<8);
    assert.ok(effect.bytes.every((b,i)=>rom[0xf0000+effect.base+i]===b));
    totals.romMatches++;
  }
  if(effect.tracks.some(t=>t.label.startsWith('FM')) && effect.voice && bank.regionAt(effect.voice)!==effect) totals.externalBanks++;
  for(const track of effect.tracks) {
    totals.tracks++;
    if(bank.regionAt(track.pc)!==effect) totals.externalEntries++;
    totals.slots[track.label]=(totals.slots[track.label]??0)+1;
    const rows=reachable(bank,track,65536);
    if([...rows.values()].some(r=>r.op===0xf2)) totals.ends++;
  }
}
console.log(totals);

// Optional Z80 trace comparison for a fixed BGM and request interrupt.
if(process.argv[4]) {
  const {spawnSync}=await import('node:child_process');
  const {parseSong}=await import('../docs/synth-smps/driver.js');
  const {readPSG}=await import('../docs/synth-smps/psg.js');
  const {startClock,advance,queueEffect}=await import('../docs/synth-smps/clock.js');
  const root=join(folder,'..');
  const driver=await readFile(join(root,'Z80Drv_0925_Final.bin'));
  const id=129, entry=driver[0x11f5];
  const prefix=(entry&128?'2-':'1-')+(entry&31).toString(16).toUpperCase().padStart(2,'0');
  const name=(await readdir(root)).find(n=>n.startsWith(prefix)&&n.endsWith('.sm2'));
  const bytes=await readFile(join(root,name));
  const music=parseSong(bytes,name);
  music.psg=readPSG(driver);
  music.initialTL=driver.slice(0,4);
  const input=Buffer.concat([driver,rom,bytes]);
  let matched=0,finished=0,writes=0;
  const byId=new Map(effects.map(fx=>[parseInt(fx.name,16),fx]));
  if(process.argv.includes('--switch')) {
    const {changeEffectMusic,restoreEffectMusic,advanceEffectQueue}=await import('../docs/synth-smps/clock.js');
    const {musicCommand}=await import('../docs/synth-smps/dac.js');
    const jingle=(await readdir(root)).find(n=>n.endsWith('.sm2') && musicCommand(driver,n)===0x98);
    const cue=startClock(parseSong(await readFile(join(root,jingle)),jingle));
    while(!cue.ended && cue.frame<600) advance(cue);
    assert.ok(cue.restore);
    assert.equal(cue.frame,211);
    // Observe active SFX, pending bytes and dispatch independently of the audio trace.
    function transition(target,first,second,third) {
      const args=[id,370,music.base,0,first,27,target,30,second+256,30,third+512,30];
      if(target===0x98) args.push(0xa0,80,0xa0,260,0xa0,360,0xa0,361);
      const run=spawnSync(process.argv[4],args.map(String),{input,maxBuffer:16*1024*1024});
      assert.equal(run.status,0);
      const states=[],pending=[],dispatch=[],priority=[];
      const buf=run.stdout;
      for(let i=0;i<buf.length;i+=9) {
        const f=buf.readUInt16LE(i),port=buf[i+2],reg=buf[i+3],v=buf[i+4];
        if(port===5 && f>=30) dispatch.push([f,v]);
        if(port===6 && f>=30) pending.push([f,reg,v]);
        if(port===7) states[f]={mode:reg,active:v};
        if(port===8) priority[f]=v;
      }
      // Compare the request path only. The sequencer supplies the RESTORE boundary.
      const host=startClock(music,()=>{},()=>{});
      const actual=[],waiting=[];
      for(let f=1;f<=361;f++) {
        if(f>=30) host.requests.forEach((request,slot)=>{
          if(request) waiting.push([f,slot,parseInt(request.effect.name,16)]);
        });
        for(let j=4;j<args.length;j+=2) if(args[j+1]===f && (args[j]&255)>=160) {
          queueEffect(host,byId.get(args[j]&255),bank,args[j]>>8,(name,error)=>{
            if(error) throw error;
            if(name && host.frame>=29) actual.push([host.frame+1,parseInt(name,16)]);
          });
        }
        if(f===30) {
          assert.ok(host.effects.size);
          changeEffectMusic(host,target);
          assert.equal(host.effects.size,0);
        } else if(f<30) {
          advance(host);
          continue;
        } else advanceEffectQueue(host);
        host.frame++;
        if(target===0x98 && f===29+cue.frame) restoreEffectMusic(host);
      }
      assert.deepEqual(actual,dispatch);
      assert.deepEqual(waiting,pending);
      assert.ok(states[30].active, 'no active effect '+first);
      assert.equal(states[31].active,0);
      assert.equal(priority[31],0);
      if(target===0x98) {
        assert.deepEqual(pending,[[31,1,second],[241,1,second],[241,2,third],[242,2,third]]);
        assert.deepEqual(dispatch,[[361,0xa0]]);
        for(let f=31;f<=361;f++) {
          assert.equal(states[f].mode,f<=240?1:2);
          assert.equal(states[f].active,0);
        }
        assert.equal(states[362].mode,0);
        assert.ok(states[362].active);
      } else {
        assert.deepEqual(pending,[[31,1,second]]);
        assert.deepEqual(dispatch,[[31,second]]);
      }
    }
    for(let target=0x81;target<=0x9f;target++) transition(target,0xec,0xda,0xa0);
    for(const fx of byId.keys()) transition(0x98,0xec,fx,0xa0);
    console.log('Music transitions passed');
  }
  const cases=[...byId.keys()].map(id=>[[id,30]]);
  if(process.argv.includes('--overlap')) {
    for(const id of byId.keys()) {
      cases.push([[id,30],[id,32]],[[0xec,30],[id,32]],[[id,30],[0xda,32]]);
    }
    for(const id of [0xb5,0xda,0xe0])
      cases.push(Array.from({length:14},(_,i)=>[id,30+i*5]));
    for(const gap of [59,60,61]) cases.push([[0xe0,30],[0xe0,30+gap]]);
  }
  if(process.argv.includes('--queue')) {
    for(const id of byId.keys()) {
      cases.push([[id,30,2],[0xda,30,1],[0xec,30,0]],
                 [[id,30,1],[0xa0,30,2]],
                 [[0xda,30,2],[0xb5,30,0],[id,31,0],[0xe0,31,2]]);
    }
  }
  for(const requests of cases) {
    const when=30, frames=600;
    const dispatch=[],selected=[],pending=[],remaining=[];
    const run=spawnSync(process.argv[4],[id,frames,music.base,0,...requests.flatMap(([id,f,s=0])=>[id+256*s,f])].map(String),{input,maxBuffer:16*1024*1024});
    assert.equal(run.status,0);
    const ref=[],actual=[],buf=run.stdout;
    for(let i=0;i<buf.length;i+=9){
      const f=buf.readUInt16LE(i),p=buf[i+2],r=buf[i+3];
      if(p===6 && f>=when) pending.push([f,r,buf[i+4]]);
      if(p===5) dispatch.push([f,buf[i+4]]);
      if(f>=when && f<=frames && p<=2 && r!==42) ref.push([f,p,r,buf[i+4]]);
    }
    let clock;
    const emit=(r,v,p)=>{if(clock?.frame>=when && r!==42) actual.push([clock.frame,p,r,v]);};
    clock=startClock(music,emit,v=>emit(0,v,2));
    try {
      for(let i=0;i<frames;i++){
        clock.requests.forEach((req,slot)=>{
          if(req) remaining.push([i+1,slot,parseInt(req.effect.name,16)]);
        });
        for(const [id,frame,slot=0] of requests) if(i===frame-1) {
          queueEffect(clock,byId.get(id),bank,slot,(name,error)=>{
            if(error) throw error;
            if(name) selected.push([clock.frame+1,parseInt(name,16)]);
          });
        }
        advance(clock);
      }
      assert.deepEqual(remaining,pending);
      assert.deepEqual(selected,dispatch);
      writes+=ref.length;
      if(!clock.effects.size) finished++;
      const diff=ref.findIndex((row,i)=>row.some((v,j)=>actual[i]?.[j]!==v));
      if(diff<0 && ref.length===actual.length) matched++;
      else console.log(requests,diff,ref.length,actual.length,ref[diff]?.slice(0,3),actual[diff]?.slice(0,3));
    } catch(error){console.log(requests,error.message);}
  }
  console.log({matched,finished,writes});
  assert.ok(writes>0);
  assert.equal(finished,cases.length);
  assert.equal(matched,cases.length);
}
