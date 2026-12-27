// SPDX-License-Identifier: BSD-3-Clause
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newProject,openProject,saveProject,runProject,createNoteLookup,projectNotes,auditionProjectNote,tableText,linkTables,sequencePath} from './project/files.js';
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

test('table navigation resolves only valid operands in the active channel',()=>{
  const fs=newProject();
  const {tableAt}=linkTables(fs);
  assert.deepEqual(tableAt('here: volume LEAD ; comment',1,13),{
    kind:'volume',path:'/tables/volume/lead.vol',address:0x4200,offset:0,from:13,end:17
  });
  assert.equal(tableAt('WAVE $4300',3,6).path,'/tables/wave/triangle.wave');
  assert.equal(tableAt('VIBRATO steady',2,14).path,'/tables/vibrato/steady.vib');
  for(const [line,ch,col] of [['VOLUME $20',3,8],['WAVE $4300',1,6],['VOLUME missing',2,9],
    ['VOLUME lead ; lead',1,15],['VOLUME lead',1,3],['VIBRATO $4200',1,10],['JUMP lead',2,7]])
    assert.equal(tableAt(line,ch,col),undefined);
  fs.writeText('/tables/volume/lead.vol',tableText(0x4200,[1,0x81,2,0x31,0,2,0x42]));
  const linked=linkTables(fs);
  assert.equal(linked.tableAt('VOLUME $4202',2,9).offset,2);
  assert.equal(linked.tableAt('VOLUME 16898',2,11).offset,2);
});

for(const profile of ['ffa','ffl2'])test(profile+' instrument audition uses the selected attack and current project files',()=>{
  const fs=newProject(profile),path='/sequences/main.seq';
  fs.writeText(path,fs.get(path).data.replace('NOTE C, 24\nEND','again: NOTE C, 24\nDUTY $40\nJUMP again')
    .replace('[CH3 $7000]\nEND','[CH3 $7000]\nWAVE triangle\nVOLUME $20\nOCTAVE 3\nNOTE C, 24\nEND'));
  const result=runProject(fs,path,5);
  assert.deepEqual(projectNotes(result,1,1),[]);
  const [first,second]=projectNotes(result,1,5);
  assert.equal(first.address,second.address);
  const play=n=>auditionProjectNote(linkTables(fs),profile,n,60);
  assert(play(first).ticks[0].includes(0x180));
  assert(play(second).ticks[0].includes(0x140));
  const wave=play(projectNotes(result,3,4)[0]);
  assert(wave.ticks[0].includes(0x2001)&&wave.ticks[0].includes(0xc20));
  assert.equal(wave.ticks.length,180);
  fs.writeText('/tables/volume/lead.vol',tableText(0x4200,[2,0x72]));
  const short=play(first);
  assert(short.ticks[0].includes(0x272));
  assert(short.ticks.length>=6&&short.ticks.length<180);
  assert.match(short.limit,/Missing volume byte at \$4202/);
  fs.writeText('/tables/volume/lead.vol',tableText(0x4200,[2,0x72,0,0,0x42]));
  assert.equal(play(first).ticks.length,180);
});

test('Keyboard and line auditions reuse one analysis until an edit or window change',()=>{
  let calls=0;
  const cache=createNoteLookup((...args)=>{calls++;return runProject(...args);});
  const fs=newProject('ffa'),path='/sequences/main.seq';
  const first=cache.read(fs,path,5);
  assert.equal(cache.read(fs,path,5),first);
  assert.deepEqual(projectNotes(first,1,5),projectNotes(runProject(fs,path,5),1,5));
  assert(!first.programs.bank);
  cache.clear();
  assert.notEqual(cache.read(fs,path,5),first);
  cache.read(fs,path,30);
  cache.read(newProject('ffl3'),path,30);
  assert.equal(calls,4);
});
