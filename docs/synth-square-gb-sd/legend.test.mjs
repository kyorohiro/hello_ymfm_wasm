// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {readGbsHeader,createGbsDriver} from '../vgm_analyzer/gbs/driver.js';
import {observeSequence,describeInstruction,linkFetches} from './analyzer/gbs_sequence.js';
import {compareFetches} from './driver/sequence.js';
import {runLegendSequence} from './driver/legend_sequence.js';
import {legendInstruction} from './analyzer/legend.js';

test('I and III use the same note nibbles and different control ranges',()=>{
  const decode=(profile,ch,...values)=>legendInstruction(Uint8Array.from(values),profile,ch);
  assert.equal(decode('ffl1',1,0x23).name,'NOTE +2 · length code 3');
  assert.equal(decode('ffl3',1,0x23).name,'NOTE +2 · length code 3');
  assert.equal(decode('ffl3',4,0x23).name,'NOISE 2 · length code 3');
  assert.equal(decode('ffl1',3,0xf8,1).data.length,2);
  assert.equal(decode('ffl3',3,0xf8,1,2).data.length,3);
  assert.equal(decode('ffl3',4,0xe6,2).name,'STEREO');
  assert.equal(decode('ffl3',2,0xe6).name,'OCTAVE 6');
  assert.deepEqual(decode('ffl3',2,0xfb,2,0,0x50).args,[2,0x5000]);
  assert.equal(decode('ffl1',2,0xf6).name,'UNKNOWN');
  assert.throws(()=>decode('ffl3',2,0xfe,0,0),/Truncated/);
});

// Optional uncompressed user files. Never store the source or a trace.
for(const [profile,count,channels,total] of [['ffl1',17,3,31820],['ffl3',20,4,67467]]){
  const path=process.env[profile.toUpperCase()+'_RAW'];
  test(profile+' · all tracks, dispatch boundaries and unchanged APU output',{skip:!path},()=>{
    const bytes=new Uint8Array(readFileSync(path));
    const digest=createHash('sha256').update(bytes).digest('hex');
    const {load}=readGbsHeader(bytes);
    const slots=new Set();
    let observed=0;
    for(let t=1;t<=count;t++){
      const driver=observeSequence(bytes,t,digest),baseline=createGbsDriver(bytes,t);
      for(let i=0;i<7200;i++)assert.deepEqual(driver.next(),baseline());
      const sequence=driver.sequence();
      assert.equal(sequence?.profile,profile);
      assert.equal(sequence.traceOnly,true);
      assert.deepEqual(compareFetches(bytes,t,sequence,7199),{matched:sequence.events.length,error:null});
      slots.add(sequence.slot);
      assert.equal(new Set(sequence.events.map(e=>e.channel)).size,channels);
      observed+=sequence.events.length;
      for(const e of linkFetches(sequence.events,7200)){
        const row=describeInstruction(bytes,load,profile,e);
        assert.notEqual(row.name,'UNKNOWN');
        if(e.next!==undefined&&e.next!==e.address+row.data.length)
          assert(row.branch&&row.args.at(-1)===e.next);
      }
    }
    assert.equal(slots.size,count);
    assert.equal(observed,total);
  });
}

function commands(profile,values){
  const first=profile==='ffl1',bytes=new Uint8Array(112+0x1100);
  bytes[4]=1;bytes[7]=0x40;
  bytes[112+(first?12:9)]=1;
  const offset=112+(first?0x635:0x82f);
  bytes.set([0,80,0,79,0,79,0,79],offset);
  bytes[112+0xf00]=255;
  bytes.set(values,112+0x1000);
  return runLegendSequence(bytes,1,profile,50).events;
}

test('I drains four initial ticks, then counts additional loop passes',()=>{
  const events=commands('ffl1',[0xe0,60,0xf9,0xde,0xfc,3,80,0xff]);
  assert.deepEqual(events.filter(e=>e.channel===1).map(e=>[e.call,e.address-0x5000]),
    [[1,0],[1,2],[1,3],[1,4],[1,3],[2,4],[2,7]]);
  assert.throws(()=>commands('ffl1',[0xfe,0,80]),/Instruction limit/);
  assert.throws(()=>commands('ffl1',[0x1f]),/Unknown duration/);
});

test('III advances twice on carry, including a tempo change and counted loop',()=>{
  const events=commands('ffl3',[0xf7,128,0xf3,2,0xdf,0xf2,4,80,0xff]);
  assert.deepEqual(events.filter(e=>e.channel===2).map(e=>[e.call,e.address-0x5000]),
    [[1,0],[1,2],[1,4],[3,5],[3,4],[5,5],[5,8]]);
  assert.throws(()=>commands('ffl3',[0xf1,0,80]),/Instruction limit/);
});

// Run synthetic rests through each original interpreter. Preserve the
// wrapper, but redirect every part to scratch space in this in-memory copy.
for(const profile of ['ffl1','ffl3']){
  const path=process.env[profile.toUpperCase()+'_RAW'];
  test(profile+' · duration index across all channels on the original CPU',{skip:!path},()=>{
    const original=new Uint8Array(readFileSync(path)),{load}=readGbsHeader(original);
    const digest=createHash('sha256').update(original).digest('hex');
    const first=profile==='ffl1',base=0x7000,at=a=>112+a-load;
    assert(original.length<at(base));
    const bytes=new Uint8Array(at(0x8000));
    bytes.set(original);
    const slot=bytes[112+(first?12:9)],n=first?3:4;
    const table=at(first?0x4635:0x482f)+(slot-1)*n*2;
    for(let j=0;j<n;j++)bytes.set([0,0x70+j],table+j*2);
    const rests=Array.from({length:first?15:16},(_,i)=>0xd0+i);
    for(let j=0;j<n;j++)bytes.set([...(j?[]:first?[0xe0,60]:[0xf7,128]),...rests,255],at(base+256*j));
    const driver=observeSequence(bytes,1,digest);
    for(let i=0;i<1500;i++)driver.next();
    const sequence=driver.sequence();
    assert.equal(sequence.profile,profile);
    assert.equal(sequence.events.length,n*(rests.length+1)+1);
    assert.deepEqual(compareFetches(bytes,1,sequence,1499),{matched:sequence.events.length,error:null});
  });
}


test('III · CH4 selects NR43 with the high nibble',{skip:!process.env.FFL3_RAW},()=>{
  const original=new Uint8Array(readFileSync(process.env.FFL3_RAW));
  const {load}=readGbsHeader(original),at=a=>112+a-load;
  const bytes=new Uint8Array(at(0x8000));
  bytes.set(original);
  const table=at(0x482f)+(bytes[112+9]-1)*8;
  for(let j=0;j<4;j++)bytes.set([0,0x70+j],table+j*2);
  bytes.set([0xf7,128,255],at(0x7000));
  bytes[at(0x7100)]=bytes[at(0x7200)]=255;
  bytes.set([0x2e,0x2f,0x3f,255],at(0x7300));
  const next=createGbsDriver(bytes,1),noise=[];
  for(let i=0;i<20;i++)for(const w of next())if(w.register===0x12)noise.push(w.value);
  assert.deepEqual(noise.slice(0,3),[2,2,3].map(id=>bytes[at(0x4619)+id]));
});
