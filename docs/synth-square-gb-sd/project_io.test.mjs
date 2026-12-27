// SPDX-License-Identifier: BSD-3-Clause
import {fileChange} from './project/file_actions.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,unzipSync,strToU8} from '../playground/vendor/fflate.js';
import {newProject,saveProject,runProject} from './project/files.js';
import {projectZip,importProject} from './project/archive.js';
import {snapshot,restore} from './project/storage.js';

for(const profile of ['ffa','ffl2'])test(profile+' exports the whole tree with plain relative paths',async()=>{
  const fs=newProject(profile),song='/sequences/main.seq';
  fs.writeText(song,fs.get(song).data+'; テスト\n');
  const bytes=projectZip(fs),files=unzipSync(bytes);
  assert.deepEqual(Object.keys(files).sort(),fs.list().map(f=>f.path.slice(1)).sort());
  const wrapped=zipSync({folder:files});
  for(const data of [bytes,wrapped,strToU8(saveProject(fs))]){
    const next=await importProject(data);
    assert.equal(saveProject(next),saveProject(fs));
    assert.deepEqual(runProject(next,song,5).trace,runProject(fs,song,5).trace);
  }
});

test('reject unrelated, ambiguous, corrupt and partial archives',async()=>{
  const fs=newProject(),files=unzipSync(projectZip(fs));
  await assert.rejects(importProject(zipSync({})),/project.json/);
  await assert.rejects(importProject(zipSync({a:files,b:files})),/project.json/);
  const bad=zipSync(files,{level:0});
  bad[30+Object.keys(files)[0].length]^=1;
  await assert.rejects(importProject(bad),/checksum/);
  delete files['sequences/main.seq'];
  await assert.rejects(importProject(zipSync(files)),/Unsupported/);
});

test('local snapshot restores file and channel selections without original input',()=>{
  const projects=['ffa','ffl2'].map(profile=>({fs:newProject(profile),channel:2,
    path:'/tables/volume/lead.vol',song:'/sequences/main.seq',dirty:true,source:{session:'PRIVATE'}}));
  const raw=snapshot(projects,1);
  assert(!JSON.stringify(raw).includes('PRIVATE'));
  const {active,items}=restore(raw);
  assert.equal(active,1);
  for(const [i,item] of items.entries()){
    assert.equal(saveProject(item.fs),saveProject(projects[i].fs));
    assert.equal(item.channel,2);
    assert.equal(item.path,'/tables/volume/lead.vol');
    assert(item.dirty);
  }
  raw.items[0].channel=4;
  assert.throws(()=>restore(raw),/selection/);
});

test('new projects include independent scripts before opening Code and preserve edits in ZIP',async()=>{
  for(const profile of ['ffa','ffl1','ffl2','ffl3']){
    const fs=newProject(profile),lead='/examples/square-gb.js',noise='/examples/sfx-noise.js';
    const source=fs.get('/index.js').data;
    assert.match(source,/setBpm\(240\)/);
    assert.equal(fs.get(lead).data,source);
    assert.match(fs.get(noise).data,/gb.playSfx/);
    fs.writeText(lead,'// edit');
    const copy=await importProject(projectZip(fs));
    assert.equal(copy.get(lead).data,'// edit');
    assert.equal(copy.get('/index.js').data,source);
  }
});


test('Files · undo preserves unrelated edits and refuses to discard newer text',()=>{
  const original=newProject(),from='/sequences/main.seq',to='/sequences/test.seq';
  const {fs,undo}=fileChange(original,{action:'rename',from,to});
  assert(!fs.get(from));
  fs.writeText('/index.js','// edited');
  assert.equal(undo(fs).get('/index.js').data,'// edited');
  fs.writeText(to,fs.get(to).data+'; new edit\n');
  assert.throws(()=>undo(fs),/Changed/);
  assert.throws(()=>fileChange(fs,{action:'delete',from:to}),/at least one/);
  assert.throws(()=>fileChange(fs,{action:'delete',from:'/index.js'}),/Required/);
  assert.throws(()=>fileChange(fs,{action:'create',to:'/examples/../bad.js',data:''}));
});

test('Files · nested folders survive archive and group operations',async()=>{
  let fs=newProject();
  for(const to of ['/examples/band/.keep','/examples/band/lead.js','/sfx/set/hit.sfx','/sequences/empty/.keep'])
    fs=fileChange(fs,{action:'create',to,data:''}).fs;
  fs=(await importProject(projectZip(fs)));
  assert(fs.get('/sequences/empty/.keep'));
  const from='/examples/band/',to='/examples/set/';
  const copy=fileChange(fs,{action:'duplicate',from,to}).fs;
  assert(copy.get(to+'lead.js'));
  assert(copy.get(from+'lead.js'));
  const deleted=fileChange(copy,{action:'delete',from});
  assert(!deleted.fs.get(from+'lead.js'));
  assert(deleted.undo(deleted.fs).get(from+'lead.js'));
});

test('Files · duplicate typed table has separate storage and loops to itself',()=>{
  const original=newProject(),from='/tables/volume/lead.vol',to='/tables/volume/copy.vol';
  const {fs}=fileChange(original,{action:'duplicate',from,to});
  assert.equal(fs.get(from).data,original.get(from).data);
  assert.match(fs.get(to).data,/^@\$4000\n20 92 00 00 40/);
});

test('Mixed Project paths survive ZIP, runtime lookup and folder moves',async()=>{
  const {saveInstrument,projectInstruments}=await import('./project/files.js');
  const {channelVoice,codeEffect}=await import('./project/code_settings.js');
  const {destination}=await import('./project/paths.js');
  const {pathSuggestions}=await import('./project/code_view.js');
  let fs=newProject();
  const dir='/自作/曲 A/',song='/sequences/main.seq';
  const before=runProject(fs,song,5);
  assert.equal(destination(dir,'solo.js','.js'),dir+'solo.js');
  assert.equal(destination(dir,'/main','.js'),'/main.js');
  assert.throws(()=>destination('/','../bad','.js'));
  fs.writeText(dir+'solo.js','// Test');
  fs.writeText(dir+'hit.sfx','CH4 2 91 32');
  saveInstrument(fs,dir+'project.json',before.notes[0]);
  for(const from of [song,'/tables/volume/lead.vol']){
    fs=fileChange(fs,{action:'rename',from,to:dir+from.split('/').at(-1)}).fs;
  }
  fs=fileChange(fs,{action:'rename',from:dir,to:'/Mixed/'}).fs;
  fs=await importProject(projectZip(fs));
  assert.equal(fs.get('/Mixed/solo.js').data,'// Test');
  assert.deepEqual(runProject(fs,'/Mixed/main.seq',5).trace,before.trace);
  assert.equal(projectInstruments(fs,'ffa')[0].instrumentPath,'/Mixed/project.json');
  for(const source of ['/Mixed/project.json',{volume:'/Mixed/lead.vol'}])
    assert(channelVoice(fs,'ffa',0,source).noteOn(60).length);
  assert(codeEffect(fs,'ffa','/Mixed/hit.sfx'));
  const paths=fs.list().map(f=>f.path);
  for(const [prefix,path] of [['gb.setInstrument(CH1, "', '/Mixed/project.json'],['gb.playSfx("','/Mixed/hit.sfx']])
    assert.deepEqual(pathSuggestions(prefix,prefix.length+1,paths).map(s=>s.label),[path]);
});
