// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {demoFm425,fm425VolumeWrites} from './sequencer/fm-audition.js';
import {fromRecord,toRecord,validateExtras} from './sequencer/fm-preset.js';

test('FM JSON preserves signed transpose, LFO, logical OP order and driver TL beyond chip TL',()=>{
  const bytes=demoFm425.slice(0,40);
  bytes.set([128,226,255,123,45,63,115,40,255,15,127,87,2,17,42,5,35,21,3,9]);
  bytes[30]=159;
  const preset=JSON.parse(JSON.stringify(fromRecord(bytes)));
  assert.equal(preset.cps1.transpose,-128);
  assert.equal(preset.cps1.loadLfo,true);
  assert.equal(preset.cps1.resetOnKey,true);
  assert.deepEqual(preset.lfo,{waveform:3,frequency:255,pmDepth:123,amDepth:45});
  assert.equal(preset.keyMask,5);
  assert.equal(preset.operators[1].am,true);
  assert.deepEqual(preset.cps1.operators.map(op=>op.tlBase),[255,42,87,21]);
  assert.equal(preset.operators[0].tl,127);
  assert.deepEqual(toRecord(preset),bytes);
});

test('legacy YM preset levels convert at reference volume, preserving destination reserved bits',()=>{
  const {lfo,cps1,...voice}=fromRecord(demoFm425.slice(40));
  const target=new Uint8Array(40);
  target[21]=128;
  const bytes=toRecord(voice,target);
  assert.equal(bytes[21]&128,128);
  assert.deepEqual(fm425VolumeWrites(0,bytes).map(w=>w.value),[0,2,1,3].map(i=>voice.operators[i].tl));
  assert.equal(target[5],0);
  assert.throws(()=>toRecord({...voice,feedback:0,algorithm:0}),/No active/);
});

test('invalid metadata cannot wrap into another V4.25 instrument',()=>{
  const voice=fromRecord(demoFm425.slice(0,40));
  for(const mutate of [v=>v.lfo.pmDepth=128,v=>v.cps1.operators.pop(),v=>v.cps1.transpose=128,
    v=>v.cps1.operators[2].biasWeight=8,v=>v.cps1.loadLfo=1,v=>v.cps1.operators[3].tlBase=-1]){
    const copy=structuredClone(voice);
    mutate(copy);
    assert.throws(()=>validateExtras(copy));
  }
});

test('V4.25 JSON round trip preserves all editable bits and leaves reserved bits in place',()=>{
  for(let offset=0;offset<40;offset++)for(let value=0;value<256;value++){
    const bytes=demoFm425.slice(0,40);
    bytes[0]=1; // Keep a valid header even when algorithm and feedback are both zero.
    bytes[offset]=value;
    const preset=JSON.parse(JSON.stringify(fromRecord(bytes)));
    assert.deepEqual(toRecord(preset,bytes),bytes);
  }
});
