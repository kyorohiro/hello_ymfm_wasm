// SPDX-License-Identifier: BSD-3-Clause
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compileMap,extendMap,parseMap,presetRefs} from './sequencer/fm-map.js';
import {demoFm425} from './sequencer/fm-audition.js';
import {fromRecord} from './sequencer/fm-preset.js';

const voice=fromRecord(demoFm425.slice(0,40));
const patch={kind:'voice',voice};
const files=new Map([
  ['/presets/kit/bass.fm.json',patch],
  ['/presets/kit/extra/keys.opm',{kind:'opm',voices:[1,2].map(algorithm=>({
    patch:{...voice,algorithm},lfo:voice.lfo,mask:7
  }))}],
  ['/presets2/bass.fm.json',patch],
  ['/presets/bass.fm.json',patch],
  ['/presets/ch10.fm.json',{kind:'channel',ch:0}],
  ['/presets/ch2.fm.json',{kind:'channel',ch:1}],
  ['/presets/kit/test.js',{kind:'code'}]
]);

test('default recursive generation separates same-named presets and expands OPM in file order',()=>{
  const refs=presetRefs(files);
  assert.deepEqual(refs,[
    '/presets/bass.fm.json','/presets/ch2.fm.json','/presets/ch10.fm.json',
    '/presets/kit/bass.fm.json',...[0,1].map(index=>({path:'/presets/kit/extra/keys.opm',index}))
  ]);
  assert.deepEqual(presetRefs(files,'/presets/kit'),refs.slice(3));
  const json=JSON.stringify({driver:'4.25',instruments:{...refs}});
  assert.deepEqual(parseMap(json,p=>p),refs);
  const bytes=compileMap(refs,files,()=>voice);
  assert.equal(bytes.length,240);
  assert.equal(bytes[165]&7,1);
  assert.equal(bytes[205]&7,2);
  assert.equal(bytes[207],7<<3);
});
test('adding an earlier name only appends and missing sources keep their INSTR',()=>{
  const previous=presetRefs(files);
  const next=new Map(files).set('/presets/a.fm.json',patch);
  const refs=extendMap(presetRefs(next),previous);
  assert.deepEqual(refs,[...previous,'/presets/a.fm.json']);
  next.delete(previous[0]);
  assert.deepEqual(extendMap(presetRefs(next),refs),refs);
  assert.throws(()=>compileMap(refs,next,()=>voice),/INSTR 0 .*bass.fm.json/);
});
test('empty, overflowing and gapped maps are rejected',()=>{
  assert.throws(()=>extendMap([]),/No FM/);
  assert.throws(()=>extendMap(Array(129).fill('a')),/128/);
  assert.throws(()=>parseMap('{"driver":"4.25","instruments":{"2":"a"}}',p=>p),/consecutive/);
});

test('one shared map keeps INSTR and logical slot order for all five drivers',()=>{
  const refs=parseMap(JSON.stringify({driver:'shared',instruments:{0:'/presets/bass.fm.json',1:'/presets/ch2.fm.json'}}),()=>{});
  const changed=structuredClone(voice);
  changed.algorithm=4;
  changed.feedback=3;
  changed.keyMask=5;
  changed.pan.right=false;
  changed.cps1.loadLfo=true;
  changed.cps1.resetOnKey=true;
  changed.pms=4;
  changed.ams=2;
  changed.lfo={frequency:203,waveform:3,pmDepth:35,amDepth:17};
  changed.operators.forEach((op,i)=>{op.mul=i+2;op.tl=i+40;});
  changed.cps1.operators[1].fixed5=true;
  changed.cps1.operators[1].falling350=true;
  for(const version of ['2.00','3.50','4.25','5.00','5.02']){
    const data=compileMap(refs,files,ch=>{assert.equal(ch,1);return changed;},undefined,version);
    const early=version==='2.00', late=version.startsWith('5.');
    const size=early||late?32:40;
    assert.equal(data.length,size*2);
    const record=data.slice(size);
    assert.deepEqual([...record.slice(0,8)],early?[40,1,3,203,35,17,66,28]:
      late?[40,203,2,163,17,3,66,92]:[0,226,203,35,17,28,66,40]);
    const mul=size===32?8:20;
    assert.deepEqual([...record.slice(mul,mul+4)],[2,4,3,5]);
    if(early)assert.deepEqual([...record.slice(12,16)],[40,42,41,43]);
    if(late)assert.deepEqual([...record.slice(28)],[40,42,169,43]);
    if(size===40)assert.equal(record[15],version==='3.50'?128:0);
  }
  assert.equal(changed.operators[1].tl,41);
});

test('32-byte records accept algorithm zero without a 40-byte end marker check',()=>{
  const patch={...voice,algorithm:0};
  for(const version of ['2.00','5.00','5.02']){
    const data=compileMap(['/presets/ch2.fm.json'],files,()=>patch,undefined,version);
    assert.equal(data[7]&7,0);
  }
});
