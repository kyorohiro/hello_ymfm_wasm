// SPDX-License-Identifier: BSD-3-Clause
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
