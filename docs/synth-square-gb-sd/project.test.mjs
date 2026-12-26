// SPDX-License-Identifier: BSD-3-Clause
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newProject,openProject,saveProject,runProject,tableText,linkTables,sequencePath} from './project/files.js';
import {importTracks} from './project/import.js';

for(const profile of ['ffa','ffl2'])test(profile+' named tables survive a standalone roundtrip',()=>{
  const fs=newProject(profile),path='/sequences/main.seq';
  fs.writeText(path,fs.get(path).data.replace('[CH3 $7000]\nEND','[CH3 $7000]\nWAVE triangle\nVOLUME $20\nOCTAVE 3\nNOTE C, 24\nEND'));
  const a=runProject(fs,path,5);
  assert(a.notes.length>=2);
  assert.deepEqual(runProject(openProject(saveProject(fs)),path,5).trace,a.trace);
  fs.writeText(path,fs.get(path).data.replace('lead','absent'));
  assert.throws(()=>runProject(fs,path,5),/Unknown table/);
});

test('table linkage refuses overlaps, missing bytes, wrong types and broken input',()=>{
  const fs=newProject(),path='/tables/volume/lead.vol';
  const {access}=linkTables(fs);
  assert.throws(()=>access('wave',0x4200,1),/Missing/);
  assert.throws(()=>access('volume',0x4204,2),/Missing/);
  fs.writeText(path,tableText(0x4300,[1]));
  assert.throws(()=>linkTables(fs),/Overlapping/);
  fs.writeText(path,tableText(0x7fff,[1,2]));
  assert.throws(()=>linkTables(fs),/outside/);
  fs.writeText(path,'@$4200\nZZ');
  assert.throws(()=>linkTables(fs),/hex bytes/);
  assert.throws(()=>openProject('[{"path":"/other","data":"x"}]'),/Invalid/);
});

test('a reference into another volume table shares its suffix after import',()=>{
  const bytes=new Uint8Array(112+0x1400);
  bytes[4]=1;bytes[7]=0x40;bytes[112+14]=1;
  const set=(addr,...b)=>bytes.set(b,112+addr-0x4000);
  set(0x4a12,0,0x51,0,0x50,0,0x52);
  set(0x5000,0xe0,0,0x42,0xd2,0x80,0xff);
  set(0x5100,0xe7,128,0xe0,2,0x42,0xd2,0x80,0xff);
  set(0x5200,0xff);
  set(0x4192,1,0,0,0x92,0x41);
  set(0x4200,1,0x80,1,0x60,0,0x02,0x42);
  const fs=openProject(saveProject(importTracks(bytes,'ffa','synthetic',5)));
  const path='/tables/volume/4202.vol';
  assert.equal(fs.get('/tables/volume/4200.vol').data,tableText(0x4200,[1,0x80]));
  assert.equal(fs.get(path).data,tableText(0x4202,[1,0x60,0,2,0x42]));
  fs.writeText(path,tableText(0x4202,[1,0x40,0,2,0x42]));
  const {words}=runProject(fs,sequencePath(1),5).trace;
  assert(words.includes(0x0240)&&words.includes(0x0740));
  assert.equal(bytes[112+0x203],0x60);
});

for(const profile of ['ffa','ffl2'])test(profile+' project table edits reach pulse pitch, envelope and Wave RAM after reopening',()=>{
  const fs=newProject(profile),path='/sequences/main.seq';
  fs.writeText(path,fs.get(path).data.replace('[CH3 $7000]\nEND','[CH3 $7000]\nWAVE triangle\nVOLUME $20\nOCTAVE 3\nNOTE C, 24\nEND'));
  const before=runProject(fs,path,5).trace;
  function edit(path,from,to){
    fs.writeText(path,fs.get(path).data.replace(from,to));
  }
  edit('/tables/volume/lead.vol','20 92','21 82');
  edit('/tables/vibrato/steady.vib','10 00','10 FF');
  edit('/tables/wave/triangle.wave','01 23','11 23');
  const after=runProject(openProject(saveProject(fs)),path,5).trace;
  const values=(trace,reg)=>Array.from(trace.words).filter(w=>w>>8===reg).map(w=>w&255);
  assert(values(after,2).includes(0x82));
  assert(values(after,32).includes(0x11));
  assert.notDeepEqual(values(after,3),values(before,3));
});
