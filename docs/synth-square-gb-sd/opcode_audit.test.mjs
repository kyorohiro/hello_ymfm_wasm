// SPDX-License-Identifier: BSD-3-Clause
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

function probe(original,profile,channel,command){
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
  const reads=[],writes=[],route=[];
  const run=createGbsDriver(bytes,1,{onRomRead(a){
    if(route.length<1000&&(route.length||a===start))route.push(a);
    if(a>=start&&a<start+16&&reads.length<20)reads.push(a-start);
  }});
  let second;
  let status='ok';
  try{for(let i=0;i<(first?270:24);i++){writes.push(run());if(reads.length>=2)second??=i;}}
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
