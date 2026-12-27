// SPDX-License-Identifier: BSD-3-Clause
import {runApu} from './driver/apu.js';
import {toSource} from './sequence_text.js';
import {compilePart} from './sequencer/draft.js';
import {runLegendSequence} from './driver/legend_sequence.js';
import {runLegendApu} from './driver/legend_apu.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {delimiter} from 'node:path';
import {readGbsHeader,createGbsDriver} from '../vgm_analyzer/gbs/driver.js';
import {sequenceProfile,observeSequence,describeInstruction} from './analyzer/gbs_sequence.js';
import {legendReaders} from './analyzer/legend.js';

function probe(original,profile,channel,command,{plays,observe,setup}={}){
  const {load}=readGbsHeader(original),at=a=>112+a-load;
  const first=profile==='ffl1',third=profile==='ffl3';
  const {table,channels}=legendReaders[profile]??{table:profile==='ffa'?0x4a12:0x49f5,channels:[2,1,3]};
  const slot=original[112+(first?12:third?9:14)];
  const ptr=at(table)+(slot-1)*2*channels.length;
  const bytes=new Uint8Array(at(0x8000));
  assert(original.length<=bytes.length);
  bytes.set(original);
  const base=first||third?0x7000:0x5000;
  let start;
  for(const [i,ch] of channels.entries()){
    const address=base+256*i;
    bytes.set([0,address>>8],ptr+2*i);
    const init=i?[]:first?[0xe0,60]:third?[0xf7,128]:[0xe7,128];
    if(ch===channel)start=address+init.length;
    bytes.set([...init,...(ch===channel?command:[]),255,255,255,255],at(address));
  }
  setup?.(bytes,at);
  const reads=[],writes=[],route=[];
  let last;

  const run=createGbsDriver(bytes,1,{onRamAccess:observe&&((a,v,w)=>observe(last,a,v,w)),onRomRead(a){
    last=a;
    if(route.length<20000&&(route.length||a===start))route.push(a);
    if(a>=start&&a<start+16&&reads.length<20)reads.push(a-start);
  }});
  let second;
  let status='ok';
  try{for(let i=0;i<(plays??(first?270:24));i++){writes.push(run());if(reads.length>=2)second??=i;}}
  catch(e){
    if(/instruction budget/.test(e.message))status='budget';
    else if(/Unsupported GBS instruction/.test(e.message))status='cpu';
    else throw e;
  }
  return {bytes,second,route,status,reads,writes,ram:run.save().ram};
}

for(const path of (process.env.SQUARE_SFX_GBS??'').split(delimiter).filter(Boolean)){
  const bytes=new Uint8Array(readFileSync(path));
  const digest=createHash('sha256').update(bytes).digest('hex');
  const profile=sequenceProfile(digest);
  assert(profile);
  const {load,count}=readGbsHeader(bytes);
  const channels=legendReaders[profile]?.channels??[2,1,3];
  if(profile==='ffa')test('FFA · mapped latch access sites across the 30 tracks',()=>{
    let last,reads=0,writes=0;
    for(let t=1;t<=count;t++){
      const run=createGbsDriver(bytes,t,{
        onRomRead(a){last=a;},
        onRamAccess(a,value,write){
          if(a!==0xc1c8)return;
          assert.equal(last,write?0x4082:0x4269);
          if(write)writes++;else reads++;
        }
      });
      for(let i=0;i<7200;i++)run();
    }
    assert.deepEqual([writes,reads],[30,84265]);
  });

  if(profile==='ffl2')test('II · postlude preserves wave and CH2/3 routing after the last END',()=>{
    for(const ch of channels)for(let pan=0;pan<4;pan++)for(const tempo of (ch===2?[48,128,255]:[128])){
      const cmd=[...(ch===2?[0xe7,tempo]:[]),0xe6,pan,...(ch===3?[0xe8,32,84]:[0xe5,128]),0xcf];
      const r=probe(bytes,profile,ch,cmd,{plays:32,setup(b,at){
        for(let i=0;i<16;i++)b[at(0x5420)+i]=i*17;
      }});
      assert.equal(r.status,'ok');
      const model=runApu(r.bytes,1,profile,31);
      const post=model.events.at(-1).call+1;
      assert.equal(model.calls[post].length,39);
      for(let i=1;i<32;i++)
        assert.deepEqual(model.calls[i]??[],r.writes[i].slice(1).map(w=>w.register*256+w.value));
    }
  });
  if(profile==='ffa'||profile==='ffl2')test(profile+' · alternate commands through both loop exits, table updates and key triggers',()=>{
    for(const ch of channels){
      const base=[0,0x5100,0x5002,0x5200][ch];
      const code=[],sites=[];
      function emit(op,...args){sites.push(code.length);code.push(op,...args);}
      function address(offset){return [(base+offset)&255,(base+offset)>>8];}
      if(ch===2)emit(0xe7,192);
      if(ch===3){emit(0xe8,32,84);emit(0xe0,32);}
      else{emit(0xe5,128);emit(0xe0,0,84);}
      emit(0xe4,16,84);
      emit(0xe6,3);
      code.push(0xd3);
      emit(0xea,2);
      const outer=code.length;
      emit(0xe3,2);
      const inner=code.length;
      code.push(0xa0);
      emit(0xeb,1,...address(code.length+5));
      code.push(0xcf);
      emit(0xe2,...address(inner));
      emit(0xe9,...address(outer));
      emit(0xe1,...address(code.length+4));
      code.push(0xcf,0xcf,255);
      const setup=(b,at)=>{
        b.set([1,0x92,1,0x82,0,0,0x54],at(0x5400));
        b.set([1,1,1,255,0,16,0x54],at(0x5410));
        b.fill(0x35,at(0x5420),at(0x5430));
      };
      const execute=cmd=>probe(bytes,profile,ch,cmd,{plays:160,setup});
      const ref=execute(code);
      assert.equal(ref.status,'ok');
      assert(ref.route.includes(base+code.length-1));
      const model=runApu(ref.bytes,1,profile,159);
      assert.equal(model.notes.length,4);
      for(let i=1;i<ref.writes.length;i++){
        const expected=ref.writes[i].slice(1).map(w=>w.register*256+w.value);
        assert.deepEqual(model.calls[i]??[],expected,'CH'+ch+' PLAY '+i);
      }
      assert(model.reads.some(r=>r.kind==='vibrato'));
      for(const indices of [...sites.map(i=>[i]),sites]){
        const alt=code.slice();
        for(const i of indices)alt[i]+=16;
        const r=execute(alt);
        assert.equal(r.status,'ok');
        assert.deepEqual(r.route,ref.route);
        const raw=Uint8Array.from(alt);
        const text=toSource(raw,ch,base,{driver:true,profile});
        assert.deepEqual(compilePart({text,base,driverProfile:profile},ch).bytes,raw);
        assert.deepEqual(runApu(r.bytes,1,profile,159),model);
        assert.deepEqual(r.writes,ref.writes);
        assert(Buffer.from(r.ram.buffer).equals(ref.ram));
      }
    }
  });
  if(profile==='ffa'||profile==='ffl3')test(profile+' · control between attacks',()=>{
    const third=profile==='ffl3';
    const setup=(b,at)=>{
      b.set([1,0x92,1,0x82,0,0,0x54],at(0x5400));
      b.set([1,1,1,255,0,16,0x54],at(0x5410));
    };
    const head=third?[0xfe,128,16,84,0,84,128,3,0xe3,0xaf]:[0xe0,0,84,0xe4,16,84,0xd3,0xa0];
    const tail=[0xa2,0xce,0xcf,255];
    const baseline=probe(bytes,profile,2,[...head,...tail],{setup,plays:96});
    assert.equal(baseline.status,'ok');
    assert(baseline.writes.slice(1).filter(frame=>frame.some(w=>w.register===9&&(w.value&128))).length>=2);
    for(const op of third?[0xfc]:[0xec,0xfc]){
      for(let v=0;v<256;v++){
        const latch=[];
        const r=probe(bytes,profile,2,[...head,op,v,...tail],{setup,plays:96,observe(last,a,value,w){
          if(!third&&a===0xc1c8)latch.push([last,value,w]);
        }});
        assert.equal(r.status,'ok');
        assert.deepEqual(r.writes,baseline.writes);
        if(!third){
          const i=latch.findIndex(([pc])=>pc===0x4384);
          assert(i>=0&&i+1<latch.length);
          assert.deepEqual(latch[i],[0x4384,v,true]);
          const read=r.route.indexOf(0x4269,r.route.indexOf(0x4384));
          assert(read>=0);
          assert.deepEqual(r.route.slice(read,read+6),[0x4269,0x426a,0x426b,0x426c,0x426d,0x428b]);
          for(const read of latch.slice(i+1))assert.deepEqual(read,[0x4269,v,false]);
        }else{
          const i=r.route.indexOf(0x4613);
          assert(i>=0);
          assert.deepEqual(r.route.slice(i,i+6),[0x4613,0x7002+head.length+1,0x4614,0x4615,0x420c,0x7002+head.length+2]);
        }
      }
    }
  });
  test(profile+' · command fetch census (INIT and 7199 PLAY calls)',()=>{
    const expected={ffa:[30,54468,185],ffl1:[17,31820,200],ffl2:[19,44423,198],ffl3:[20,67467,180]};
    let total=0;
    const set=new Set();
    for(let track=1;track<=count;track++){
      const driver=observeSequence(bytes,track,digest);
      for(let i=0;i<7200;i++)driver.next();
      const {events}=driver.sequence();
      assert(events.length<50000);
      total+=events.length;
      for(const e of events){
        const row=describeInstruction(bytes,load,profile,e);
        assert.notEqual(row.name,'UNKNOWN');
        const op=row.data[0];
        if(profile==='ffa'||profile==='ffl2')assert(op<=0xeb||op===255);
        if(profile==="ffl1")assert(op!==0xf5&&op!==0xf6&&!(op<0xe0&&(op&15)===15));
        if(profile==='ffl3')assert(op!==0xfc&&op!==0xfd);
        set.add(op);
      }
    }
    assert.deepEqual([count,total,set.size],expected[profile]);
  });

  if(profile==='ffa'||profile==='ffl3')test(profile+' · CH2 control argument sweep',()=>{
    for(const op of profile==='ffa'?[0xec,0xfc]:[0xfc]){
      const ref=probe(bytes,profile,2,[op,0]);
      assert.equal(ref.status,'ok');
      assert.deepEqual(ref.reads,[0,1,2]);
      for(let value=0;value<256;value++){
        const r=probe(bytes,profile,2,[op,value]);
        assert.equal(r.status,'ok');
        assert.deepEqual(r.reads,ref.reads);
        assert.deepEqual(r.writes,ref.writes);
        if(profile==='ffa'){
          assert.equal(r.ram[0xc1c8],value);
          r.ram[0xc1c8]=0;
        }
        assert(Buffer.from(r.ram.buffer).equals(ref.ram));
      }
    }
  });

  if(profile==='ffl3'||profile==='ffl1')test(profile+' · unsupported channel combinations stall before operand fetch',()=>{
    for(const ch of channels){
      const ops=profile==='ffl1'?[0xf6]:{
        1:[0xf7,0xf8,0xfc,0xfd],2:[0xf8,0xfd],3:[0xf5,0xf7,0xfc,0xfd],
        4:[0xe4,0xe5,0xe7,0xe8,0xec,0xed,0xee,0xef,0xf4,0xf5,0xf7,0xf8,0xfc,0xfd,0xfe]
      }[ch];
      for(const op of ops){
        const r=probe(bytes,profile,ch,[op]);
        assert.equal(r.status,'budget');
        assert.deepEqual(r.reads,[0]);
      }
    }
  });

  if(profile==='ffa'||profile==='ffl2')test(profile+' · E/F dispatch pairs with matching operands',()=>{
    for(const ch of channels){
      const next=(ch===2?0x5002:ch===1?0x5100:0x5200)+3;
      const target=[next&255,next>>8];
      const operands=[ch===3?[32]:[0,0x54],target,target,[2],[0,0x54],[128],[3],[128],[0,0x54],target,[2],[0,...target]];
      for(const [i,args] of operands.entries()){
        if((i===5&&ch===3)||(i===8&&ch!==3)||(i===7&&ch!==2))continue;
        const a=probe(bytes,profile,ch,[0xe0+i,...args]);
        const b=probe(bytes,profile,ch,[0xf0+i,...args]);
        assert.equal(a.status,'ok');
        assert.equal(b.status,'ok');
        assert(a.reads.length>1);
        assert.deepEqual(a.route,b.route);
        assert.deepEqual(a.reads,b.reads);
        assert.deepEqual(a.writes,b.writes);
        assert(Buffer.from(a.ram.buffer).equals(b.ram));
      }
    }
  });
  // Record only CPU outcomes and fetched offsets. A return is not proof of a valid command.
  if(profile==='ffa'||profile==='ffl2')test(profile+' · unresolved high commands with FF padding',()=>{
    const outcomes=profile==='ffa'?[
      'ok0 cpu0 cpu0 cpu0 ok0 cpu0 cpu0',
      'ok012 ok0 cpu0 ok0 ok012 ok0 cpu0',
      'cpu0 cpu0 cpu0 ok0 cpu0 cpu0 cpu0'
    ]:[
      'ok0 budget0 ok01 cpu0 ok0 budget0 ok01',
      'ok0 budget0 ok01 cpu0 ok0 budget0 ok01',
      'cpu0 cpu0 cpu0 ok0 cpu0 cpu0 cpu0'
    ];
    for(const ch of channels){
      const observed=[0xec,0xed,0xee,0xef,0xfc,0xfd,0xfe].map(op=>{
        const r=probe(bytes,profile,ch,[op]);
        return r.status+r.reads.join('');
      });
      assert.equal(observed.join(' '),outcomes[ch-1]);
    }
  });

  if(profile==='ffl1')test('I · duration 15 shares the first pitch byte',()=>{
    const addr=112+0x4412-load;
    assert.equal(bytes[addr],44);
    for(const v of [1,7,42,44,128,255,0]){
      const copy=bytes.slice();
      copy[addr]=v;
      for(const ch of channels){
        const r=probe(copy,profile,ch,[0xdf]);
        assert.equal(r.status,'ok');
        assert.equal(r.second,Math.max(1,(v||256)-2));
        const {events}=runLegendSequence(r.bytes,1,profile,260);
        const end=events.filter(e=>e.channel===ch).at(-1);
        assert.equal(end.call,r.second);
      }
    }
    for(const ch of channels){
      const wait=probe(bytes,profile,ch,[0x0f]);
      assert.equal(wait.status,'ok');
      assert.equal(wait.second,254);
      assert(!wait.route.includes(0x4412));
    }
    for(const ch of channels)for(let k=0;k<14;k++){
      const r=probe(bytes,profile,ch,[0xef,0xf2,0xf7,0,0xf7,64,0xf7,128,0xf7,192,0x3e,(k<<4)|15,0xce]);
      assert.equal(r.status,'ok');
      const model=runLegendApu(r.bytes,1,profile,260);

      for(let i=0;i<=260;i++){
        const actual=r.writes[i].filter(w=>w.type==="gameboy-dmg-write").map(w=>w.register*256+w.value);
        assert.deepEqual(model.calls[i]??[],actual,'CH'+ch+' key '+k+' PLAY '+i);
      }
    }
  });
}
