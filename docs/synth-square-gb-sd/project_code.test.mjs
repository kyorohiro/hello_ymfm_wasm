// SPDX-License-Identifier: BSD-3-Clause
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectRuntime} from './project/code.js';
import {newProject,linkTables,runProject,saveInstrument} from './project/files.js';
import {importProject,projectZip} from './project/archive.js';
import {createDriverInstrument} from './driver/apu.js';
import {holdNote} from './keyboard_view.js';

function output(){
  const writes=[],nodes=[];
  const apu={
    outputs:2,
    writeGameboyApu(r,v){writes.push((r<<8)|v);},
    render(buffer,count,offset){writes.push([count,offset]);}
  };
  const context={
    currentTime:0,
    createBuffer(_,frames,rate){return {duration:frames/rate};},
    createBufferSource(){
      const node={connect(){},disconnect(){},start(time){this.time=time;},stop(){this.stopped=true;}};
      nodes.push(node);
      return node;
    }
  };
  return {writes,nodes,context,apu,reset(){writes.length=0;}};
}

const header='const gb=await useSoundChip("square-gb");\n';
for(const profile of ['ffa','ffl2','ffl1','ffl3']){
  test(profile+' · Project JavaScript and Keyboard share attack, queued frames and REST',async t=>{
    const fs=newProject(profile);
    const notes=runProject(fs,'/sequences/main.seq',5).notes;
    const n=profile==='ffl3'?notes.find(v=>v.ch===4):notes[0];
    const path=saveInstrument(fs,'Test',n);
    fs.writeText('/index.js',header+'const lead=gb.instrument("'+path+'");lead.noteOn(60);lead.noteOff();');
    const project=await importProject(projectZip(fs));
    const keyboard=output(),code=output();
    const instrument=createDriverInstrument(null,profile,()=>linkTables(fs),n);
    const runtime=projectRuntime(project,code,assert.fail);
    t.after(()=>runtime.stop());
    assert.equal(code.nodes.length,0);
    holdNote(keyboard,instrument,60,assert.fail)();
    await runtime.run(project.get('/index.js').data);
    assert.equal(runtime.sounding,false);
    assert.equal(code.nodes.length,1);
    assert(code.nodes[0].stopped);
    assert.deepEqual(code.writes,keyboard.writes);
  });
}

test('retrigger, stale handle, Stop, missing files and range errors',async t=>{
  const fs=newProject('ffa');
  saveInstrument(fs,'Lead',runProject(fs,'/sequences/main.seq',5).notes[0]);
  const out=output(),runtime=projectRuntime(fs,out,assert.fail);
  t.after(()=>runtime.stop());
  const init=header+'const a=gb.instrument("/instruments/Lead.json");';
  await runtime.run(init+'const b=gb.instrument("/instruments/Lead.json");a.noteOn(60);b.noteOn(65);a.noteOff();');
  assert(runtime.sounding);
  assert(out.nodes[0].stopped);
  assert(!out.nodes[1].stopped);
  await runtime.stop();
  assert(out.nodes.every(n=>n.stopped));
  await assert.rejects(runtime.run(header+'gb.instrument("/missing");'),/Unknown Project/);
  await assert.rejects(runtime.run(init+'a.noteOn(0);'),/MIDI/);
  assert(!runtime.sounding);
});

test('180 PLAYs · Code and Keyboard schedule the same modulation and fractional frames',async t=>{
  const fs=newProject('ffl1');
  const note=runProject(fs,'/sequences/main.seq',5).notes[0];
  saveInstrument(fs,'Lead',note);
  const keyboard=output(),code=output();
  const runtime=projectRuntime(fs,code,assert.fail);
  t.after(()=>runtime.stop());
  t.mock.timers.enable({apis:['setTimeout']});
  const off=holdNote(keyboard,createDriverInstrument(null,'ffl1',()=>linkTables(fs),note),60,assert.fail);
  await runtime.run(header+'gb.instrument("/instruments/Lead.json").noteOn(60);');
  for(let batch=1;batch<45;batch++){
    keyboard.context.currentTime=code.context.currentTime=batch*0.067;
    t.mock.timers.tick(67);
  }
  off();
  await runtime.stop();
  assert.equal(code.nodes.length,45);
  assert.equal(code.writes.filter(Array.isArray).length,180);
  assert.deepEqual(code.writes,keyboard.writes);
  assert.deepEqual(code.nodes.map(n=>n.time),keyboard.nodes.map(n=>n.time));
  assert(code.nodes.every(n=>n.stopped));
});

test('same instrument and key · delayed release only affects its own attack',async t=>{
  const fs=newProject('ffa'),out=output();
  saveInstrument(fs,'Lead',runProject(fs,'/sequences/main.seq',5).notes[0]);
  const states=[];
  const runtime=projectRuntime(fs,out,assert.fail,()=>states.push(runtime.sounding));
  t.after(()=>runtime.stop());
  await runtime.run(header+`
    const lead=gb.instrument('/instruments/Lead.json');
    const first=lead.noteOn(60);
    const second=lead.noteOn(60);
    first.noteOff();
    log('old release');
    second.noteOff();
    second.noteOff();
    log('released');
    lead.noteOn(64);
    second.noteOff();
    log('another key');
    lead.noteOff();
    log('instrument release');
  `);
  assert.deepEqual(states,[true,false,true,false]);
  assert.equal(out.nodes.length,3);
  assert(out.nodes.every(n=>n.stopped));
});

test('held notes keep their tables until retrigger, which restarts the attack',async t=>{
  const fs=newProject('ffa'),out=output();
  const note=runProject(fs,'/sequences/main.seq',5).notes[0];
  saveInstrument(fs,'Lead',note);
  const path='/tables/volume/lead.vol';
  const original=fs.get(path).data;
  const before=createDriverInstrument(null,'ffa',()=>linkTables(fs),note);
  before.noteOn(60);
  const runtime=projectRuntime(fs,out,assert.fail,()=>{
    fs.writeText(path,original.replace('92','72'));
  });
  t.after(()=>runtime.stop());
  await runtime.run(header+`
    const lead=gb.instrument('/instruments/Lead.json');
    lead.noteOn(60);
    log('edit');
    lead.noteOn(60);
  `);
  assert(out.nodes[0].stopped);
  assert(out.writes.includes(0x272));
  assert(!out.writes.includes(0x292));
  const held=Array.from({length:150},()=>before.tick()).flat();
  assert(held.includes(0x292));
  assert(!held.includes(0x272));
  assert(before.noteOn(60).includes(0x272));
});

for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  test(profile+' · playSfx uses the saved records and completes on the audio clock',async t=>{
    const fs=newProject(profile),out=output();
    fs.writeText('/sfx/hit.sfx','CH4 2 91 32\nCH1 1 00 80 82 40 86');
    const runtime=projectRuntime(fs,out,assert.fail);
    t.after(()=>runtime.stop());
    const run=runtime.run(header+'await gb.playSfx("/sfx/hit.sfx");');
    await new Promise(resolve=>setImmediate(resolve));
    assert(runtime.sounding);
    assert(out.writes.includes(0x1232));
    assert(out.writes.includes(0x0340));
    assert.equal(out.nodes.length,3);
    out.context.currentTime=1;
    await run;
    assert(!runtime.sounding);
  });
}

test('SFX can be replaced and stopped without the old request stopping its successor',async t=>{
  const fs=newProject(),out=output();
  fs.writeText('/sfx/hit.sfx','CH4 120 91 32');
  const runtime=projectRuntime(fs,out,assert.fail);
  t.after(()=>runtime.stop());
  await runtime.run(header+'const first=gb.playSfx("/sfx/hit.sfx");gb.playSfx("/sfx/hit.sfx").catch(()=>{});await first;');
  assert(runtime.sounding);
  assert(out.nodes[0].stopped);
  assert(!out.nodes.at(-1).stopped);
  await runtime.stop();
  assert(!runtime.sounding);
  assert(out.nodes.every(n=>n.stopped));
});
