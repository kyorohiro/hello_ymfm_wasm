// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadProject } from './project.js';
import { pitchByte } from './keyboard.js';

test('legacy saved voice, script drafts and accepted source survive reload',()=>{
  const storage=Object.create({
    getItem(key){return this[key]??null;}, setItem(key,value){this[key]=value;}
  });
  const voice=JSON.stringify({version:1,pitch:91,frames:[[128,0,1,0]]});
  storage.setItem('tetorica.mea8000.file/テスト',voice);
  storage.setItem('tetorica.mea8000.selection','テスト');
  const a=loadProject(storage);
  assert.equal(a.workspace.working.get(a.instrument).data,voice);
  const original=a.workspace.saved.get('/index.js').data;
  a.workspace.setAutoSave(false);
  a.workspace.working.writeText('/index.js','// draft');
  a.persist(a.instrument);
  const b=loadProject(storage);
  assert.equal(b.workspace.saved.get('/index.js').data,original);
  assert.equal(b.workspace.working.get('/index.js').data,'// draft');
  assert.equal(b.instrument,a.instrument);
  b.workspace.saveAll();
  b.persist(b.instrument);
  assert.throws(()=>a.persist(a.instrument),/Another tab/);
});

test('keyboard and Code share the representable initial pitch range',()=>{
  assert.equal(pitchByte('A4'),220);
  assert.equal(pitchByte(69),220);
  assert.equal(pitchByte('B4'),247);
  assert.throws(()=>pitchByte('C5'),RangeError);
});
