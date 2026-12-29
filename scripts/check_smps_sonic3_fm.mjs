// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {sonic3Modulations} from '../docs/synth-smps/sonic3.js';
import {sonic3FM,sonic3PSG,sonic3DAC} from '../docs/synth-smps/sonic3_fm.js';
import {sonic3LockOn,sonic3Folder,sonic3Music} from '../docs/synth-smps/sonic3_folder.js';
import {sonic3DACSample} from '../docs/synth-smps/sonic3_dac.js';
const probe={bytes:Uint8Array.from({length:1024},(_,i)=>15*(i%16)+15),rate:4};
let heldWindows=0,heldWrites=0,heldEdges=0,controlWrites=0,changed=0;
let windows=0,skips=0,dacWrites=0,retriggers=0;
const [root,helper,mode,second]=process.argv.slice(2);
const all=mode==='all';
assert.ok(all || !mode || mode==='psg' || mode==='dac', 'Optional third argument must be psg, dac or all');
const psg=mode==='psg',dac=mode==='dac';
const read=n=>readFileSync(join(root,n));
const names=readdirSync(root).filter(n=>/\.s3k$/i.test(n));
const knuckles=all && readdirSync(root).includes('Z80Drv_Final.bin');
const cart=dir=>readdirSync(dir,{recursive:true}).map(name=>[name.replaceAll('\\','/'),{arrayBuffer:()=>readFileSync(join(dir,name))}]);
if(second) assert.ok(knuckles);
const folder=second?await sonic3LockOn(cart(root),cart(second)):all?await sonic3Folder(cart(root)):null;
const driver=folder?.driver??read('Z80Drv.bin'),shared=folder?.shared??read('InsSet.17D8.bin');
const bank=folder?.bank??sonic3Modulations(read('Modulat.lst'));
const {songs,bankAt}=folder??sonic3Music(driver,names.map(name=>[name,read(name)]));
const banks=new Map();
if(folder && !knuckles) {
  assert.equal(folder.drums.size,68);
  assert.equal(new Set([...folder.drums.values()].map(d=>d.bytes)).size,47);
  assert.equal(folder.drums.get(2).bytes,folder.drums.get(3).bytes);
  assert.notEqual(folder.drums.get(2).rate,folder.drums.get(3).rate);
}
for(const song of songs.values()) {
  if(!banks.has(song.bankId)) banks.set(song.bankId,Buffer.alloc(32768));
  banks.get(song.bankId).set(song.bytes,song.base-32768);
}
const errors={};
let maxCycles=0,overBudget=0,restores=0,ymCount=0,psgCount=0;
let requests=0,noise=0,tracks=0,frames=0,writes=0,voices=0,cross=0;
for(const [id,song] of songs) for(const track of all?[{label:"All"}]:song.tracks.filter(t=>t.label.startsWith(dac?'DAC':psg?'PSG':'FM'))) {
  const input=Buffer.concat([driver,banks.get(song.bankId)]);
  input.set(song.bytes,driver.length+song.base-32768);
  tracks++;
  const ref=execFileSync(helper,[song.base,all?'A':dac?'D':psg?track.label.replace("PSG","P"):track.label.slice(2),7200],{input,maxBuffer:8*1024*1024});
  const out=[];
  const onVoice=address=>out.push(2,address&255,address>>8);
  const ym=(r,v,p)=>out.push(p,r,v);
  if(all) {
    const updates=[],checks=[];
    let request;
    const clock=folder.clock(id,{onVoice,ym,psg:v=>out.push(4,0,v),request:v=>{request=v;out.push(5,0,v);}});
    let pos=0;
    for(let i=0;i<7200;i++) {
      if(ref[pos]===8) {assert.equal(clock.state.command,255);pos+=3;restores++;break;}
      const start=pos;
      while(pos<ref.length && ref[pos]!==6 && ref[pos]<11) {
        if(ref[pos]===5) requests++;
        else if(ref[pos]===2) voices++;
        else {writes++; if(ref[pos]===4) psgCount++; else ymCount++;}
        pos+=3;
      }
      const end=pos;
      while(pos<ref.length && ref[pos]>=11) {
        const rows=[],edges=[];
        while(pos<ref.length && ref[pos]!==15) {
          if(ref[pos]===11) edges.push(Boolean(ref[pos+2]));
          else {
            assert.equal(ref[pos],12);
            assert.equal(ref[pos+3],13);
            assert.equal(ref[pos+6],14);
            rows.push([ref.readUInt16LE(pos+4)+65536*ref[pos+7],ref[pos+1],ref[pos+2]]);
            pos+=6;
          }
          pos+=3;
        }
        checks.push({i,rows,edges,variant:ref[pos+1],accepted:ref[pos+2]});
        pos+=3;
      }
      assert.equal(ref[pos],6);
      // Add the 13-cycle IM1 entry to the observed handler body.
      const cycles=ref.readUInt16LE(pos+1)+65536*ref[pos+4]+13;
      maxCycles=Math.max(cycles,maxCycles);
      if(cycles>59659) {
        overBudget++;
        if(knuckles) console.log({musicId:id-128,frame:i,cycles});
      }
      request=null;
      clock.tick();
      updates.push({cost:cycles,next:request?probe:null});
      const context='ID '+(id-128)+' update '+i;
      assert.ok(ref.subarray(start,end).equals(Buffer.from(out)),context+' ordered writes');
      assert.equal(ref[pos+3],9);
      assert.equal(clock.state.command??0,ref[pos+5],context+' host request');
      pos+=6;
      out.length=0;
      for(const t of clock.tracks) {
        const active=t && !t.state.stopped;
        const pc=active?t.state.pc:0;
        out.push(7,pc&255,pc>>8,10,active?128:0,active?t.state.wait:0);
      }
      out.push(3,clock.state.accumulator,clock.state.tempo);
      assert.ok(ref.subarray(pos,pos+out.length).equals(Buffer.from(out)),context+' track state');
      pos+=out.length;
      frames++;
      out.length=0;
    }
    assert.equal(pos,ref.length);
    let control;
    for(const {i,rows,edges,variant,accepted} of checks) {
      const phase=variant?520:1000,hold=variant===2;
      let tick=i,busy=0;
      const irqs=[],got=[];
      assert.equal(edges.length,4);
      for(const [n,skip] of edges.entries()) {
        const at=phase+n*59659;
        assert.equal(skip,at<busy);
        if(skip && !hold) {if(!variant) skips++;continue;}
        if(skip) heldEdges++;
        const update=updates[tick++];
        irqs.push({at,...update,held:skip});
        busy=Math.max(at,busy)+update.cost;
        if(!variant && update.next) retriggers++;
      }
      assert.equal(irqs.length,accepted);
      sonic3DACSample(probe.bytes,probe.rate,(...row)=>{
        if(row[0]<phase+4*59659) got.push(row);
      },irqs);
      const context='Foreground DAC ID '+(id-128)+' update '+i;
      assert.equal(got.length,rows.length,context);
      for(let k=0;k<rows.length;k++) assert.deepEqual(got[k],rows[k],context+' write '+k);
      if(variant===1) {
        control=rows;
        controlWrites+=rows.length;
        continue;
      }
      if(hold) {
        if(control.length!==rows.length || rows.some((r,k)=>r[0]!==control[k][0])) changed++;
        heldWindows++;
        heldWrites+=rows.length;
        continue;
      }
      windows++;
      dacWrites+=rows.length;
    }
    continue;
  }
  const player=dac
    ? sonic3DAC(song,track,{driver},ym,v=>out.push(5,0,v))
    : psg
    ? sonic3PSG(song,track,{driver,bank},v=>out.push(4,0,v))
    : sonic3FM(song,track,{driver,bank,shared,songs,bankAt,onVoice},ym);
  let pos=0,i=0;
  for(;pos<ref.length;i++) {
    try {
      const start=pos;
      while(ref[pos]!==3) {
        if(ref[pos]===5) requests++;
        else if(ref[pos]===2) {
          voices++;
          if(id===0xa0 && track.label==='FM4' && ref.readUInt16LE(pos+1)===0xa8e5) cross++;
        } else {
          if(ref[pos]===4 && (ref[pos+2]&0xf0)===0xe0) noise++;
          writes++;
        }
        pos+=3;
        if(pos>=ref.length) throw Error('Missing tick boundary');
      }
      player.tick();
      if(!ref.subarray(start,pos).equals(Buffer.from(out)))
        throw Error('Ordered chip writes or voice address');
      if(ref.readUInt16LE(pos+1)!==(player.state.stopped?0:player.state.pc)) throw Error('Next PC or stop');
      pos+=3;
      frames++;
      out.length=0;
    } catch(e) {
      errors[e.message]??=[0,id-128,track.label,i];
      errors[e.message][0]++;
      break;
    }
  }
  if(pos===ref.length) assert.ok(i>0 && (player.state.stopped || i===7200));
}
const totals={songs:songs.size,tracks,frames,writes,voices,cross};
console.log({...totals,noise,requests,errors});
assert.deepEqual(errors,{});
if(knuckles) {
  const timing={windows,skips,dacWrites,retriggers,heldWindows,heldWrites,heldEdges,controlWrites,changed,maxCycles,overBudget};
  console.log({...timing,restores,ymCount,psgCount});
  if(second) {
    assert.deepEqual(timing,{windows:62,skips:16,dacWrites:55623,retriggers:53,
      heldWindows:16,heldWrites:12544,heldEdges:16,controlWrites:13364,changed:16,maxCycles:70782,overBudget:16});
    assert.deepEqual({songs:songs.size,frames,requests,voices,restores,ymCount,psgCount},
      {songs:50,frames:353020,requests:21973,voices:3157,restores:1,ymCount:2428678,psgCount:1633839});
  } else {
    assert.deepEqual(timing,{windows:31,skips:3,dacWrites:28786,retriggers:24,
      heldWindows:3,heldWrites:2421,heldEdges:3,controlWrites:2560,changed:3,maxCycles:62598,overBudget:3});
    assert.deepEqual({songs:songs.size,frames,requests,voices,restores,ymCount,psgCount},
      {songs:29,frames:201820,requests:12349,voices:1488,restores:1,ymCount:1365326,psgCount:727879});
  }
} else if(all) {
  assert.deepEqual({heldWindows,heldWrites,heldEdges,controlWrites,changed},
    {heldWindows:16,heldWrites:12442,heldEdges:16,controlWrites:13296,changed:16});
  console.log({windows,skips,dacWrites,retriggers,maxCycles,overBudget,restores,ymCount,psgCount});
  assert.deepEqual({windows,skips,dacWrites,retriggers,overBudget},
    {windows:61,skips:16,dacWrites:54736,retriggers:48,overBudget:16});
  assert.deepEqual({songs:songs.size,frames,requests,voices,restores,ymCount,psgCount},
    {songs:50,frames:352996,requests:21584,voices:3275,restores:1,ymCount:2415634,psgCount:1549358});
}
else if(dac) assert.deepEqual({...totals,requests},{songs:50,tracks:50,frames:312265,writes:50489,voices:0,cross:0,requests:25074});
else if(!psg) assert.deepEqual(totals,{songs:50,tracks:251,frames:1540867,writes:2423149,voices:3948,cross:2});
else assert.deepEqual({...totals,noise},{songs:50,tracks:150,frames:590267,writes:1551231,voices:0,cross:0,noise:33});
