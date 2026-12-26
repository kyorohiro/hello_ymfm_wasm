// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {delimiter} from 'node:path';
import {probe} from './sfx_probe.mjs';

test('SFX offsets require an exact known revision',()=>{
  assert.throws(()=>probe(new Uint8Array(112)),/Unrecognized GBS revision/);
});

const expected={
  ffa: [30,[1,13,10,13],509,0,782,12,0],
  ffl1:[17,[0,7,18,11],900,0,597,10,0],
  ffl2:[19,[0,16,18,23],364,0,596,10,0],
  ffl3:[20,[0,20,16,29],387,125,607,25,2]
};
const paths=(process.env.SQUARE_SFX_GBS??'').split(delimiter).filter(Boolean);
test('SFX requests, retrigger and channel contention across four revisions',{skip:!paths.length},async()=>{
  const seen=new Set();
  for(const path of paths){
    const bytes=await readFile(path),original=Buffer.from(bytes);
    const {profile,count,normal,redirected,size,active,timing,conflict,loops,recovery,nullRecovery,durations,comparison}=probe(bytes);
    assert(bytes.equals(original));
    seen.add(profile);
    const [tracks,masks,pulse,noise,other,afterPulse,afterNoise]=expected[profile];
    assert.equal(count,tracks);
    assert.equal(normal,profile==='ffl2'?0:tracks);
    assert.equal(redirected,profile==='ffl2'?tracks:null);
    assert.deepEqual(active,masks);
    assert.equal(size,masks.reduce((a,b)=>a+b));
    assert.deepEqual(timing,[[[0,3,5],[0,2,6]],[[0,1,4,6],[0,1,3,7]]]);
    assert.equal(loops.length,16);
    loops.forEach((stats,value)=>{
      const repeats=value||256;
      assert.deepEqual(stats,[[repeats,2*repeats],[repeats,3*repeats]]);
    });
    const [ch1,ch4]=recovery;
    const first=profile==='ffl1';
    assert.equal(durations,first?223:238);
    const [plays,writes]={ffa:[1331,8360],ffl1:[1193,8338],ffl2:[1220,7700],ffl3:[1226,7760]}[profile];
    assert.deepEqual(comparison,{plays,writes,ends:count});
    assert.deepEqual(ch1.end,first?{'0,1,2,3,4':16,'2,4,0,1,2,3,4':1}:{'0,1,2,3,4':count});
    assert.deepEqual(ch4.end,first?{none:count}:{'17,18,19':count});
    assert.deepEqual([ch1.held,ch1.paired,ch1.matched,ch1.baselinePairs,ch4.held],
      first?[224,112,112,112,0]:[0,0,0,0,0]);
    assert.deepEqual(recovery.map(s=>[s.after,s.last,s.other]),{
      ffa:[[12,33,0],[0,0,6]],ffl1:[[10,57,0],[0,0,0]],
      ffl2:[[10,48,0],[0,0,3]],ffl3:[[54,138,2],[2,34,24]]
    }[profile]);
    assert.deepEqual(nullRecovery,profile==='ffl3'?recovery.map(s=>({...s,other:0})):null);
    const [held,end,after]=conflict.totals;
    assert.deepEqual(held[0].slice(0,2),[pulse,profile==='ffl1'?224:0]);
    assert.deepEqual(conflict.residual,profile==='ffl1'?[0,0,112,0,112]:[0,0,0,0,0]);
    assert.deepEqual(held[1].slice(0,2),[noise,0]);
    assert.deepEqual(held[2],[other,other,0]);
    assert.equal(end[1][1],profile==='ffl1'?0:3*tracks);
    assert.deepEqual(after.map(group=>group[2]),[afterPulse,afterNoise,0]);
    assert.equal(end[2][2],0);
  }
  assert.deepEqual(seen,new Set(Object.keys(expected)));
});
