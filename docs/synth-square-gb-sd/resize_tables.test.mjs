// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {resizeStep,planCopies} from './project/resize_tables.js';
import {instrumentObject} from './project/instruments.js';
import {channelVoice} from './project/code_settings.js';
import {previewTables,keyboardTable} from './project/keyboard_tables.js';
import {newProject,runProject,linkTables,saveInstrument,projectInstruments} from './project/files.js';
import {createDriverInstrument} from './driver/apu.js';
import {traceAttack} from './project/instrument_editor.js';
import {projectZip,importProject} from './project/archive.js';

for(const first of [true,false]){
  test('Loop follows its entry · '+(first?'relative':'absolute'),()=>{
    const jump=n=>first?[0,n]:[0,n,80];
    const input=Uint8Array.of(1,10,2,20,3,30,...jump(4));
    const edit=(b,i,d)=>resizeStep(b,0x5000,first,i,d);
    const added=edit(input,0,1);
    assert.deepEqual([...added],[1,10,1,10,2,20,3,30,...jump(6)]);
    assert.deepEqual(edit(added,1,-1),input);
    assert.deepEqual([...edit(input,2,-1)],[1,10,2,20,...jump(2)]);
    assert.throws(()=>edit(Uint8Array.of(1,10),0,-1),/at least one/);
    assert.throws(()=>edit(Uint8Array.of(1,10,...jump(4)),0,1),/outside/);
    assert.deepEqual([...edit(Uint8Array.of(1,10),0,1)],[1,10,1,10,...jump(0)]);
  });
}
for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  test(profile+' · copied streams survive ZIP, preserving the original bank and sequence',async()=>{
    const fs=newProject(profile),tables=linkTables(fs),data={profile,tables};
    const path='/sequences/main.seq',notes=runProject(fs,path,5).notes;
    const before=fs.list().map(f=>[f.path,f.data]);
    const trace=(note,bank)=>traceAttack(createDriverInstrument(null,profile,()=>bank,note),note.ch);
    for(const ch of [1,3]){
      const note=notes.find(n=>n.ch===ch)??{...notes[0],ch:3,volume:32,wave:0x4300};
      const edits=new Map();
      for(const kind of ['wave','vibrato','volume']){
        const stream=keyboardTable(note,data,kind);
        if(!stream)continue;
        if(kind==='wave')stream.bytes[0]^=0xf0;
        else{
          stream.bytes=resizeStep(stream.bytes,stream.base,profile==='ffl1',0,1);
          stream.bytes[0]=2;
          stream.bytes[3]^=kind==='volume'?0x10:3;
        }
        edits.set(kind,stream);
      }
      const stream=keyboardTable(note,data,ch===3?'wave':'volume');
      stream.bytes[1]^=16;
      const inline=instrumentObject(profile,note,previewTables(null,new Map([['edit',stream]])));
      const copied=obj=>traceAttack(channelVoice(fs,profile,ch-1,obj),ch);
      const bank=data.tables.bank.slice();
      bank.set(stream.bytes,stream.base);
      assert.deepEqual(copied(inline),trace(note,{...data.tables,bank}));
      const plan=planCopies(note,data,edits);
      const preview=trace(plan.attack,plan.tables);
      const object=instrumentObject(profile,plan.attack,previewTables(plan,edits));
      assert.deepEqual(copied(object),preview);
      assert.throws(()=>copied({...object,tables:[...object.tables,object.tables[0]]}),/Overlapping/);
      assert.throws(()=>copied({...object,tables:[{...object.tables[0],bytes:[256]}]}),/table byte/);
      assert.notDeepEqual(preview,trace(note,tables));
      saveInstrument(fs,'Copy'+ch,plan.attack,plan.files);
      const restored=await importProject(projectZip(fs));
      const copy=projectInstruments(restored,profile).find(n=>n.ch===ch);
      assert.deepEqual(trace(copy,linkTables(restored)),preview);
      assert.deepEqual(runProject(restored,path,5).notes,notes);
      for(const [p,text] of before)assert.equal(restored.get(p).data,text);
      data.tables=linkTables(fs);
    }
  });
}
test('Failed copy leaves no files behind',()=>{
  const fs=newProject(),n=runProject(fs,'/sequences/main.seq',5).notes[0];
  const file={path:'/tables/volume/other.vol',data:'@$4200\n01 02'};
  assert.throws(()=>saveInstrument(fs,'Overlap',n,[file]),/Overlapping/);
  assert(!fs.get(file.path));
  assert(!fs.get('/instruments/Overlap.json'));
});
