// SPDX-License-Identifier: BSD-3-Clause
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
