// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {demoFm350,fm350VolumeWrites} from './sequencer/fm-audition.js';
import {assembleSong} from './sequencer/assembler.js';
import {Cps1Score} from './sequencer/score.js';
import {dispatch} from './sequencer/dispatch.js';

test('3.50 TL bias crosses the midpoint, aliases bit 7 and leaves unweighted slots at baseline within each half',()=>{
  const record=demoFm350.slice(0,40);
  record.set([2,0,0x70,2,0,0,2,0,0x10,2,0,0x30],8);
  const levels=bias=>fm350VolumeWrites(0,record,127,0,bias,127,1).map(w=>w.value);
  assert.deepEqual(levels(0),[31,18,19,23]);
  assert.deepEqual(levels(63),[18,18,18,18]);
  assert.deepEqual(levels(64),[17,17,17,17]);
  assert.deepEqual(levels(127),[4,17,16,12]);
  assert.deepEqual(levels(255),levels(127));
});

test('3.50 score dispatches patch before attack and combines master and VOL only on carriers',()=>{
  const options={version:'3.50',base:0x4000,fmInstrumentTable:demoFm350};
  const source='TRACK FM2\nINSTR 1\nOCTAVE 3\nVOL 107\nMASTER_VOL 114\nTL_BIAS 0\nNOTE 13, 1\nEND';
  const score=Cps1Score.fromBinary(assembleSong(source,options),options);
  const audible=new Set();
  const batches=score.stepTick().instructions.map(row=>dispatch(row,audible,'3.50',[]).writes);
  assert.equal(batches[0].length,22);
  assert.deepEqual(batches.slice(1,-1),[[],[],[],[]]);
  assert.deepEqual(batches.at(-1).map(w=>[w.register,w.value]),
    [[97,16],[105,127],[113,64],[121,127],[41,62],[49,0],[8,121]]);
});

test('3.50 key response uses both KC curves and saturates high levels',()=>{
  const patch=demoFm350.slice(0,40);
  patch.set([1,15,0,1,143,0,120,0,0,2,0,0],8);
  const levels=kc=>fm350VolumeWrites(0,patch,127,kc,0,127,1).map(w=>w.value);
  assert.deepEqual(levels(0),[17,46,127,18]);
  assert.deepEqual(levels(64),[32,31,127,18]);
  assert.deepEqual(levels(126),[46,17,127,18]);
});

test('3.50 header selects the master latch and reset restores the matching baseline',()=>{
  const options={version:'3.50',base:0x4000,fmInstrumentTable:demoFm350};
  for (const priority of [0,1,127]) {
    const source='PRIORITY '+priority+'\nTRACK FM1\nMASTER_VOL 115\nREST 1\nEND\nTRACK FM2\nINSTR 0\nOCTAVE 3\nNOTE 13, 1\nEND';
    const bytes=assembleSong(source,options);
    assert.equal(bytes[0],priority);
    const score=Cps1Score.fromBinary(bytes,options);
    assert.equal(score.getState().priority,priority);
    const rows=score.stepTick().instructions;
    assert.equal(rows[0].fmMasterAttenuation,priority?12:16);
    assert.deepEqual(rows.at(-1).fmPreview.writes[0],{register:97,value:priority?16:20});
    score.reset();
    assert.equal(score.getState().fmMasterAttenuation,priority?0:4);
  }
});

test('3.50 all master bytes wrap before the music adjustment and carrier clamp',()=>{
  const options={version:'3.50',base:0x4000,fmInstrumentTable:demoFm350};
  for (const priority of [0,1]) {
    for(let value=0;value<256;value++){
      const source='PRIORITY '+priority+'\nTRACK FM1\nMASTER_VOL '+value+'\nINSTR 0\nOCTAVE 3\nNOTE 13, 1\nEND';
      const score=Cps1Score.fromBinary(assembleSong(source,options),options);
      const rows=score.stepTick().instructions;
      const raw=value<=127 ? 127-value : 383-value;
      assert.equal(score.getState().fmMasterAttenuation,priority?raw:Math.min(127,raw+4));
      assert.equal(rows.at(-1).fmPreview.writes[0].value,Math.min(127,raw+(priority?4:8)));
    }
  }
});

test('PRIORITY is a single 3.50 header directive, never a track opcode',()=>{
  const track='TRACK FM1\nEND';
  for (const source of ['PRIORITY 128\n'+track,'PRIORITY 0\nPRIORITY 1\n'+track,track+'\nPRIORITY 0'])
    assert.throws(()=>assembleSong(source,{version:'3.50'}),SyntaxError);
  assert.throws(()=>assembleSong('PRIORITY 1\n'+track,{version:'4.25'}),SyntaxError);
});
