// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {tableFiles,tableSet,parseSet} from './table_files.js';

function memory(){
  const data=new Map([['other-app','ignored']]);
  return {get length(){return data.size;},key:i=>[...data.keys()][i],
    getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
}
const banks={wave:'01 23 45 67 89 ab cd ef fe dc ba 98 76 54 32 10',volume:'01 F2 00 00 51',vibrato:'01 FF 00 00 52'};
test('independent sets survive reload, replacement and deletion',()=>{
  const storage=memory(),files=tableFiles(storage);
  const a=tableSet('波形 1',banks),b=tableSet('波形 2',{...banks,wave:banks.wave+' '+banks.wave});
  files.save(a);files.save(b);
  assert.deepEqual(tableFiles(storage).load(a.name),a);
  assert.deepEqual(files.load(b.name).wave,a.wave+'\n'+a.wave);
  files.save({...a,volume:'FF 82'});
  assert.equal(files.load(a.name).volume,'FF 82');
  files.remove(a.name);
  assert.deepEqual(tableFiles(storage).names(),[b.name]);
  assert.deepEqual(parseSet(JSON.stringify(b)),b);
  assert.equal(storage.getItem('other-app'),'ignored');
});
test('invalid data and storage errors leave previous banks intact',()=>{
  const storage=memory(),files=tableFiles(storage),a=tableSet('one',banks);
  files.save(a);
  for(const patch of [{name:'../escape'},{volume:'G0'},{wave:'01'},{vibrato:'AA '.repeat(200)}])
    assert.throws(()=>files.save({...a,...patch}));
  assert.throws(()=>parseSet(JSON.stringify({...a,format:'unsupported'})));
  storage.setItem=()=>{throw Error('full');};
  assert.throws(()=>files.save({...a,volume:'FF 82'}),/full/);
  assert.deepEqual(files.load('one'),a);
  assert.deepEqual(tableFiles(storage).load('one'),a);
});
