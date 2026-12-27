// SPDX-License-Identifier: BSD-3-Clause
import {keyboardTable} from './project/keyboard_tables.js';
import {sections,editValue} from './table_editor.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {instrumentFields,traceAttack} from './project/instrument_editor.js';
import {newProject,runProject,linkTables,saveInstrument,projectInstruments} from './project/files.js';
import {createDriverInstrument} from './driver/apu.js';
import {projectZip,importProject} from './project/archive.js';

for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  test(profile+' · Keyboard draft uses driver tables and survives ZIP without changing the sequence',async()=>{
    const fs=newProject(profile),path='/sequences/main.seq';
    const notes=runProject(fs,path,5).notes,tables=linkTables(fs);
    const original=structuredClone(notes);
    const trace=(n,t=tables)=>traceAttack(createDriverInstrument(null,profile,()=>t,n),n.ch);
    const expected=[];
    for(const ch of new Set(notes.map(n=>n.ch))){
      const n=notes.find(n=>n.ch===ch);
      let draft=n;
      const fields=instrumentFields(n,{notes,tables,profile});
      assert(fields.some(f=>f.label.startsWith('Volume')||f.label==='Wave level'));
      for(const f of fields){
        const other=f.choices.find(([v])=>v!==f.value);
        if(!other)continue;
        draft=f.set(draft,other[0]);
        if(f.label==='Duty')assert.equal(draft.duty&63,n.duty&63);
        assert.equal(trace(draft).pitch.length,96);
      }
      assert.notDeepEqual(draft,n);
      saveInstrument(fs,'Variant'+ch,draft);
      expected.push(trace(draft));
    }
    assert.deepEqual(notes,original);
    const copy=await importProject(projectZip(fs));
    assert.deepEqual(runProject(copy,path,5).notes,original);
    const reloaded=projectInstruments(copy,profile).sort((a,b)=>a.ch-b.ch);
    assert.deepEqual(reloaded.map(n=>trace(n,linkTables(copy))),expected);
  });
}

test('Driver preview holds register values and reports a short imported table without inventing a tail',()=>{
  let i=0;
  const voice={noteOn:()=>[0x02a2,0x0334,0x0482],tick(){
    if(++i===3)throw Error('Missing volume byte');
    return i===1?[]:[0x0337,0x0252];
  }};
  const result=traceAttack(voice,1);
  assert.deepEqual(result.pitch,[0x234,0x234,0x237]);
  assert.deepEqual(result.level,[10,10,5]);
  assert.match(result.warning,/3 PLAY calls .*Missing volume byte/);
});

test('CH3 preview decodes Wave RAM in playback order and shows the level separately',()=>{
  const trace=traceAttack({noteOn:()=>[0x200f,0x2173,0x2faa,0x0c40],tick:()=>[]},3);
  assert.deepEqual(trace.wave.slice(0,4),[0,15,7,3]);
  assert.equal(trace.wave.length,32);
  assert.equal(trace.wave.at(-1),10);
  assert.equal(trace.level[0],7.5);
});


for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  test(profile+' · edit both keyboard streams on an isolated bank',()=>{
    const fs=newProject(profile),tables=linkTables(fs);
    const notes=runProject(fs,'/sequences/main.seq',5).notes;
    const lead=notes.find(n=>n.ch===1);
    const preview=bank=>traceAttack(createDriverInstrument(null,profile,()=>({...tables,bank}),lead),1);
    const original=preview(tables.bank),bank=tables.bank.slice();
    for(const kind of ['volume','vibrato']){
      const {bytes,base}=keyboardTable(lead,{tables,profile},kind);
      const [section]=sections(bytes,base,profile);
      assert.equal(section.jump,base);
      bytes[1]=editValue(bytes[1],kind==='volume'?5:4,kind==='volume');
      if(kind==='volume')assert.equal(bytes[1]&15,tables.bank[base+1]&15);
      bank.set(bytes,base);
    }
    const edited=preview(bank);
    assert.notDeepEqual(edited.level,original.level);
    assert.notDeepEqual(edited.pitch,original.pitch);
    assert.deepEqual(preview(tables.bank),original);
    for(const n of notes){
      if(n.ch===3&&profile!=='ffl1')assert.equal(keyboardTable(n,{tables,profile},'volume'),undefined);
      if(n.ch===4)assert.equal(keyboardTable(n,{tables,profile},'vibrato'),undefined);
    }
  });
}
test('Keyboard editor stops at a redirect or incomplete pair, never exposes neighboring bytes',()=>{
  const file={base:10,end:19,kind:'volume'};
  const tables={find:()=>file,bank:new Uint8Array(19)};
  tables.bank.set([2,0xb2,3,0xa2,0,10,0,2,0xff],10);
  const read=()=>keyboardTable({volume:12,ch:1},{tables,profile:'ffa'},'volume').bytes;
  assert.deepEqual([...read()],[3,0xa2,0,10,0]);
  file.end=16;
  assert.deepEqual([...read()],[3,0xa2]);
  file.end=13;
  assert.throws(read,/complete duration/);
});

for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  test(profile+' · Keyboard cursor reports driver reads without changing APU writes',()=>{
    const fs=newProject(profile),tables=linkTables(fs);
    const notes=runProject(fs,'/sequences/main.seq',5).notes;
    for(const note of notes){
      const steps={volume:[],vibrato:[]};
      let tick=0;
      const onTableStep=(kind,offset)=>steps[kind].push([tick,offset]);
      const monitored=createDriverInstrument(null,profile,()=>({...tables,onTableStep}),note);
      const plain=createDriverInstrument(null,profile,()=>tables,note);
      for(;tick<120;tick++){
        const run=v=>tick?v.tick():v.noteOn(60);
        assert.deepEqual(run(monitored),run(plain));
      }
      if(note.ch===4)assert.deepEqual(steps.vibrato,[]);
      if(note.ch===3&&profile!=='ffl1')assert.deepEqual(steps.volume,[]);
      if(note.ch!==1)continue;
      assert.deepEqual(steps.volume[0],[0,0]);
      if(profile==='ffl1'||profile==='ffl3'){
        const first=profile==='ffl1';
        assert.deepEqual(steps.vibrato.slice(0,5),first?
          [[0,0],[1,2],[4,4],[7,6],[10,0]]:[[0,0],[9,2],[18,4],[27,6],[36,0]]);
        assert.deepEqual(steps.volume.find(([,o])=>o===2),[first?8:30,2]);
      }else assert.deepEqual(steps.vibrato,[[0,0],[48,0],[96,0]]);
    }
  });
}
