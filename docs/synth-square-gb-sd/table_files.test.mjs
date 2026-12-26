// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {tableFiles,tableSet,parseSet} from './table_files.js';

import {sequence,sequenceFiles,parseSequence} from './sequence_files.js';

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


const draft=sequence('波形 1',{
  profile:'ffa',base:'50ab',
  tracks:[
    {enabled:false,text:'; draft',hex:null},
    {enabled:true,text:'again: NOTE C, 8\nREPEAT again',hex:'80 E2'},
    {enabled:true,text:'WAVE $5500',hex:''}
  ]
});

test('sequence retains incomplete Hex, source comments and inactive tracks apart from same-name tables',()=>{
  const storage=memory(),songs=sequenceFiles(storage),tables=tableFiles(storage);
  const set=tableSet(draft.name,banks);
  tables.save(set);
  songs.save(draft);
  assert.deepEqual(sequenceFiles(storage).load(draft.name),draft);
  assert.deepEqual(parseSequence(JSON.stringify(draft)),draft);
  assert.deepEqual(tableFiles(storage).load(draft.name),set);
  songs.remove(draft.name);
  assert.deepEqual(sequenceFiles(storage).names(),[]);
  assert.deepEqual(tableFiles(storage).load(draft.name),set);
});

test('reject malformed sequences before replacing a saved draft',()=>{
  const storage=memory(),songs=sequenceFiles(storage);
  songs.save(draft);
  for(const patch of [{name:'../outside'},{profile:'other'},{base:'FFFFF'},
    {format:'other'},{tracks:[]},{tracks:draft.tracks.map(t=>({...t,enabled:false}))},
    {tracks:draft.tracks.map(t=>({...t,hex:'F'.repeat(12001)}))}])
    assert.throws(()=>songs.save({...draft,...patch}));
  assert.deepEqual(sequenceFiles(storage).load(draft.name),draft);
});

import {createVirtualFileSystem} from '../js/tetorica_virtual_files/filesystem.js';
test('Code reads songs and table banks independently in one project',async()=>{
  const store=memory();
  for(const reload of [false,true]){
    const fs=createVirtualFileSystem(),read=fs.createFileReader();
    const songs=sequenceFiles(store,fs),tables=tableFiles(store,fs);
    fs.writeText('/index.js','log(1)');
    if(!reload){
      songs.save(draft);
      tables.save(tableSet(draft.name,banks));
    }
    assert.equal(await read('/index.js'),'log(1)');
    assert.deepEqual(await read('/songs/波形 1.sequence.json',{type:'json'}),draft);
    if(reload){
      songs.remove(draft.name);
      await assert.rejects(read('/songs/波形 1.sequence.json'),/not found/);
    }
    assert.equal(await read('/tables/volume/波形 1.hex'),banks.volume);
  }
});
