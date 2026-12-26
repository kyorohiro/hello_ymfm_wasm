// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {readGbsHeader,createGbsDriver} from '../vgm_analyzer/gbs/driver.js';
import {observeSequence,describeInstruction,linkFetches} from './analyzer/gbs_sequence.js';
import {legendInstruction} from './analyzer/legend.js';

test('I and III use opposite note nibbles and different control ranges',()=>{
  const decode=(profile,ch,...values)=>legendInstruction(Uint8Array.from(values),profile,ch);
  assert.equal(decode('ffl1',1,0x23).name,'NOTE +2 · length code 3');
  assert.equal(decode('ffl3',1,0x23).name,'NOTE +3 · length code 2');
  assert.equal(decode('ffl3',4,0x23).name,'NOISE 3 · length code 2');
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
