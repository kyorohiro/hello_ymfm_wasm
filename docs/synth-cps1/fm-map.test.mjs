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
