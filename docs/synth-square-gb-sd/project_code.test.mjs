// SPDX-License-Identifier: BSD-3-Clause
import {readFileSync} from 'node:fs';
import {GAMEBOY_CODE_METHODS} from '../synth-dmg/code_endpoint.js';
import {apiGroups} from './project/reference.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {instrumentObject} from './project/instruments.js';
import {codeEffect,channelVoice} from './project/code_settings.js';
import {example} from './project/code_examples.js';
import {projectRuntime} from './project/code.js';
import {convertSequence} from './project/sequence_js.js';
import {convertEffect} from './project/effect_js.js';
import {compileProject,newProject,linkTables,runProject,saveInstrument} from './project/files.js';
import {importProject,projectZip} from './project/archive.js';
import {streamApu,createDriverInstrument} from './driver/apu.js';
import {holdNote,instrumentExample} from './keyboard_view.js';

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

for(const profile of ['ffa','ffl2','ffl1','ffl3']){
  test(profile+' · built-in driver attack works without reading a sequence',async t=>{
    const fs=newProject(profile),out=output();
    fs.writeText('/sequences/main.seq','not a sequence');
    const runtime=projectRuntime(fs,out,assert.fail);
    t.after(()=>runtime.stop());
    await runtime.run(header+'gb.instrument().noteOn(60);');
    assert(out.writes.some(w=>(w&0xff80)===0x480),JSON.stringify(out.writes));
    assert(runtime.sounding);
  });
}
test('named Project tables and CH2 duty selection',async t=>{
  const fs=newProject(),out=output();
  const runtime=projectRuntime(fs,out,assert.fail);
  t.after(()=>runtime.stop());
  await runtime.run(header+'gb.instrument({channel:CH2,duty:1,volume:"lead",vibrato:"steady"}).noteOn(60);');
  assert(out.writes.includes(0x640));
  assert(out.writes.includes(0x792));
  await assert.rejects(runtime.run(header+'gb.instrument({volume:"missing"});'),/Unknown table/);
});
test('direct Game Boy and Square sound together, with independent gates and shared Stop',async t=>{
  const out=output(),raw=output();
  const runtime=projectRuntime(newProject(),out,assert.fail,undefined,async()=>raw);
  t.after(()=>runtime.stop());
  await runtime.run(header+`
    const dmg=await useSoundChip('gameboy');
    await dmg.pulse.setDuty(CH1,0.25);
    await dmg.pulse.noteOn(CH1,60);
    await dmg.wave.noteOn(60);
    await dmg.noise.keyOn();
    await dmg.noise.noteOff();
    gb.instrument().noteOn(60);
  `);
  for(const r of [4,14,19])assert(raw.writes.some(w=>(w&0xff80)===(r<<8|128)));
  assert(raw.writes.includes(0x1100));
  assert(out.nodes.length&&raw.nodes.length);
  await runtime.stop();
  assert(!runtime.sounding);
  assert([...out.nodes,...raw.nodes].every(n=>n.stopped));
});
test('CH3 uses NR32 level and the Project wave table',async t=>{
  const out=output(),runtime=projectRuntime(newProject('ffl2'),out,assert.fail);
  t.after(()=>runtime.stop());
  await runtime.run(header+'gb.instrument({channel:CH3,wave:"triangle",level:64}).noteOn(60);');
  assert(out.writes.includes(0x0c40));
  assert(out.writes.includes(0x2001));
});

test('scale names play exactly like MIDI on all four drivers',async t=>{
  for(const p of ['ffa','ffl1','ffl2','ffl3']){
    const out=output(),runtime=projectRuntime(newProject(p),out,assert.fail);
    t.after(()=>runtime.stop());
    const play=async pitch=>{
      await runtime.run(header+'const inst=gb.instrument();inst.noteOn('+pitch+');inst.noteOff();');
      assert(!runtime.sounding);
      return out.writes.slice();
    };
    assert.deepEqual(await play('scale("E3","minorPentatonic",2)[0]'),await play('52'));
    assert.deepEqual(await play('"F#4"'),await play('66'));
    await play('choose(scale("E3","minorPentatonic",2))');
  }
});

test('DMG editorSource follows the Sound Chip channel',async t=>{
  for(const ch of [0,1,2,3]){
    const raw=output(),runtime=projectRuntime(newProject(),output(),assert.fail,undefined,async()=>raw,()=>ch);
    t.after(()=>runtime.stop());
    await runtime.run(`
      const gb=await useSoundChip("gameboy");
      const source=(await gb.getState()).editorSource;
      const note=choose(scale("E3","minorPentatonic",2));
      if(source==="noise")await gb.noise.keyOn();
      else if(source==="wave")await gb.wave.noteOn(note);
      else await gb.pulse.noteOn(CH1,note);
    `);
    assert(raw.writes.some(w=>(w&0xff80)===([4,4,14,19][ch]<<8|128)));
  }
});

for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  test(profile+' · inline Pulse, Wave and independent CH release',async t=>{
    const fs=newProject(profile),out=output(),runtime=projectRuntime(fs,out,assert.fail);
    t.after(()=>runtime.stop());
    const setup=example().split('setBpm')[0];
    await runtime.run(setup+`
      gb.setDuty(CH2,1);
      gb.setWave(CH3,Array(16).fill(0x5a));
      gb.noteOn(CH1,60);
      gb.noteOn(CH2,64);
      gb.noteOn(CH3,55);
      await Promise.resolve();
      gb.noteOff(CH1);
    `);
    assert(out.writes.some(w=>(w&0xff80)===0x480));
    assert(out.writes.some(w=>(w&0xff80)===0x980));
    assert(out.writes.includes(0x205a));
    out.context.currentTime=.1;
    for(let i=0;i<50&&!out.writes.includes(0x1566);i++)await new Promise(r=>setTimeout(r,10));
    assert.equal(out.writes.filter(w=>w>>8===21).at(-1),0x1566);
    assert(runtime.sounding);
    await runtime.stop();
    assert(!runtime.sounding);
  });
  test(profile+' · SFX settings and register bytes match the saved file',()=>{
    const fs=newProject(profile);
    fs.writeText('/sfx/synth.sfx','CH1 12 27 80 F2 00 86\nCH4 12 A2 43');
    const input=codeEffect(fs,profile,{ch1:[{ticks:12,sweep:39,duty:128,envelope:242,frequency:1536}],
      ch4:[{ticks:12,volume:10,direction:'down',pace:2,divisor:3,shift:4,width:15}]});
    const file=codeEffect(fs,profile,'/sfx/synth.sfx');
    for(const id of ['pulse','noise'])assert.deepEqual(input[id].bytes,file[id].bytes);
  });
}

test('two liveLoops share an APU and a CH1 release leaves CH2 on',async t=>{
  const out=output(),runtime=projectRuntime(newProject(),out,assert.fail);
  t.after(()=>runtime.stop());
  const result=await runtime.run(header+`
    liveLoop("lead",async()=>{gb.noteOn(CH1,"C4");await beat(0.25);gb.noteOff(CH1);await beat(2);});
    liveLoop("bass",async()=>{gb.noteOn(CH2,"C3");await beat(2);gb.noteOff(CH2);});
  `);
  assert.equal(result.loopNames.length,2);
  await new Promise(resolve=>setImmediate(resolve));
  out.context.currentTime=.3;
  for(let i=0;i<50&&!out.writes.includes(0x1522);i++){
    out.context.currentTime+=.01;
    await new Promise(r=>setTimeout(r,10));
  }
  assert.equal(out.writes.filter(w=>w>>8===21).at(-1),0x1522);
  assert(runtime.sounding);
  await runtime.stop();
  assert(out.nodes.every(node=>node.stopped));
});

test('named tables, inline tables, saved instrument and its JSON produce the same pulse',()=>{
  const fs=newProject('ffa');
  const path=saveInstrument(fs,'Lead',runProject(fs,'/sequences/main.seq',1).notes[0]);
  const attack=source=>channelVoice(fs,'ffa',0,source).noteOn(60);
  const expected=attack(path);
  assert.deepEqual(attack(JSON.parse(fs.get(path).data)),expected);
  assert.deepEqual(attack({volume:'/tables/volume/lead.vol',vibrato:'steady'}),expected);
  assert.deepEqual(attack({volume:[32,0x92],vibrato:[16,0]}),expected);
  assert.throws(()=>channelVoice(fs,'ffa',2,path),/channel type/);
  assert.throws(()=>attack({volume:[0,1]}),/duration/);
  assert.throws(()=>codeEffect(fs,'ffa',{ch4:[{ticks:8,pace:8}]}),/pace/);
});

test('WASM · separate non-silent output pairs for every supported music channel',async t=>{
  const {outputEngine}=await import('./output.mjs');
  const engine=await outputEngine(44100);
  t.after(()=>engine.dispose());
  for(const profile of ['ffa','ffl1','ffl2','ffl3']){
    const out=output(),levels=[];
    out.reset=()=>engine.reset();
    out.apu.writeGameboyApu=(r,v)=>engine.writeGameboyApu(r,v);
    out.apu.render=(_,count)=>{
      const data=engine.processChannelFrames(count);
      for(let i=0;i<8;i++){
        const samples=data.subarray(i*count,(i+1)*count);
        levels[i]=Math.max(...samples)-Math.min(...samples);
      }
    };
    const runtime=projectRuntime(newProject(profile),out,assert.fail);
    try{
      await runtime.run(example().split('setBpm')[0]+
        'gb.noteOn(CH1,60);gb.noteOn(CH2,64);gb.noteOn(CH3,55);'+
        (profile==='ffl3'?'gb.noteOn(CH4,60);':''));
      assert.equal(levels.length,8);
      for(let i=0;i<8;i++)assert.equal(levels[i]>.001,i<6||profile==='ffl3',profile+' output '+i);
    }finally{await runtime.stop();}
  }
});

for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  test(profile+' · fixed envelope, timed rows, explicit repeat and long hold',()=>{
    const fs=newProject(profile);
    const env={initial:9,direction:'down',pace:2};
    const rows=[{duration:2,...env},{duration:4,initial:7,direction:'up',pace:1}];
    const trace=(volume,loop)=>{
      const voice=channelVoice(fs,profile,0,{volume});
      const attack=voice.noteOn(60,loop);
      const later=Array.from({length:850},()=>voice.tick()).flat();
      return {attack,later:later.filter(w=>w>>8===2||(w&0xff80)===0x480)};
    };
    assert.deepEqual(trace(env,true).later,[]);
    assert.deepEqual(trace(rows),trace([2,0x92,4,0x79]));
    assert.deepEqual(trace(rows,false),trace(rows));
    assert.deepEqual(trace(rows).later.filter(w=>w>>8===2).map(w=>w&15),[9]);
    assert(trace(rows,true).later.length>20);
    assert.deepEqual(trace([12,0x92]).later,[]);
    assert.throws(()=>trace([{...env,duration:0}]),/duration/);
    assert.throws(()=>trace({...env,pace:8}),/pace/);
  });
}

test('Code accepts loop options and validates the envelope before playing',async t=>{
  const out=output(),runtime=projectRuntime(newProject('ffa'),out,assert.fail);
  t.after(()=>runtime.stop());
  await runtime.run(header+`
    gb.setVolume(CH1,[{duration:1,initial:9,direction:"down",pace:2}]);
    gb.noteOn(CH1,60,{loop:true});
  `);
  for(let i=0;i<30&&out.writes.filter(w=>w===0x292).length<=3;i++){
    out.context.currentTime+=.05;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert(out.writes.filter(w=>w===0x292).length>3);
  await assert.rejects(runtime.run(header+'gb.noteOn(CH1,60,{loop:1});'),/boolean/);
});

test('release fades only CH1 over 8 ms in live and stereo output',async()=>{
  const {createChannelApu}=await import('./chip_output.js');
  for(const live of [true,false]){
    const engine={processChannelFrames(n){
      const data=new Float32Array(8*n);
      data.fill(.5,0,2*n);data.fill(.25,2*n,4*n);
      return data;
    }};
    const apu=await createChannelApu(async()=>engine,live);
    const planes=Array.from({length:apu.outputs},()=>new Float32Array(735));
    apu.render({sampleRate:44100,copyToChannel:(data,i)=>planes[i].set(data),getChannelData:i=>planes[i]},735,0,[{length:353,offset:0}]);
    const baseline=live?0:.25;
    for(const side of [0,1]){
      assert.equal(planes[side][0],baseline+.5);
      assert.equal(planes[side][176],baseline+.25);
      assert(planes[side].slice(352).every(x=>x===baseline));
      if(live)assert(planes[side+2].every(x=>x===.25));
    }
  }
});

test('releaseMs belongs to the attack, with a per-note override and immediate REST',async t=>{
  const out=output(),tails=[];
  out.apu.render=(_,count,start,fades)=>{if(fades)tails.push(fades.map(f=>({...f})));};
  const runtime=projectRuntime(newProject('ffa'),out,assert.fail);
  t.after(()=>runtime.stop());
  await runtime.run(header+`
    gb.setInstrument(CH1,{duty:2,releaseMs:100});
    gb.setDuty(CH1,1);
    gb.setInstrument(CH2,{duty:2,releaseMs:100});
    gb.setInstrument(CH3,{releaseMs:0});
    gb.noteOn(CH1,60);
    gb.noteOn(CH2,64);
    gb.noteOn(CH3,55);
    await Promise.resolve();
    gb.setInstrument(CH1,{releaseMs:0});
    gb.noteOff(CH1);
    gb.noteOff(CH2,{releaseMs:20});
    gb.noteOff(CH3);
  `);
  assert.equal(out.writes.filter(w=>w>>8===21).at(-1),0x1533);
  for(let i=0;i<50&&runtime.sounding;i++){
    out.context.currentTime+=.05;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert(!runtime.sounding);
  assert.equal(tails[0][0].length,4410);
  assert.equal(tails[0][1].length,882);
  assert.equal(tails.filter(f=>f[1]).length,2);
  assert.equal(tails.length,6);
  assert.equal(tails[1][0].offset,738);
  await assert.rejects(runtime.run(header+'gb.setInstrument(CH1,{releaseMs:-1});'),/releaseMs/);
});

test('JS reference covers the driver, runtime declarations and direct DMG endpoint',()=>{
  const types=readFileSync(new URL('./project-driver.d.ts',import.meta.url),'utf8');
  const driver=types.split('interface ProjectDriver {')[1].split('\n}')[0];
  const docs=apiGroups.map(([,rows])=>rows.flat().join(' '));
  for(const [,method] of driver.matchAll(/^  (\w+)\(/gm))
    assert.ok(docs[0].includes('gb.'+method+'('),method);
  for(const [,name] of types.matchAll(/^declare function (\w+)/gm))
    assert.ok(docs.join(' ').includes(name+'('),name);
  for(const method of GAMEBOY_CODE_METHODS)
    assert.ok(docs[2].includes(method),method);
});

for(const profile of ['ffa','ffl2','ffl1','ffl3']){
  test(profile+' · Use in Code plays saved attacks on their own channels',async t=>{
    const fs=newProject(profile);
    const notes=runProject(fs,'/sequences/main.seq',5).notes;
    const out=output(),runtime=projectRuntime(fs,out,assert.fail);
    t.after(()=>runtime.stop());
    const clock=setInterval(()=>{out.context.currentTime+=.05;},10);
    t.after(()=>clearInterval(clock));
    for(const ch of new Set(notes.map(n=>n.ch))){
      const instrumentPath=saveInstrument(fs,'Voice'+ch,notes.find(n=>n.ch===ch));
      const before=out.nodes.length;
      await runtime.run('setBpm(240);\n'+instrumentExample({ch,instrumentPath},45));
      assert(out.nodes.length>before);
      for(let i=0;i<50&&runtime.sounding;i++)await new Promise(r=>setTimeout(r,10));
      assert(!runtime.sounding);
      const attack=notes.find(n=>n.ch===ch);
      const start=out.nodes.length;
      await runtime.run('setBpm(240);\n'+instrumentExample(attack,45,instrumentObject(profile,attack)));
      assert(out.nodes.length>start);
      for(let i=0;i<50&&runtime.sounding;i++)await new Promise(r=>setTimeout(r,10));
      assert(!runtime.sounding);
    }
  });
}

test('Keyboard shows only the PLAY already reached by the audio clock and cancels pending frames',t=>{
  const keyboard=output(),shown=[];
  let pending,position=0;
  const old=Object.getOwnPropertyDescriptors(globalThis);
  t.after(()=>{
    for(const name of ['requestAnimationFrame','cancelAnimationFrame']){
      if(old[name])Object.defineProperty(globalThis,name,old[name]);
      else delete globalThis[name];
    }
  });
  globalThis.requestAnimationFrame=fn=>{pending=fn;return 1;};
  globalThis.cancelAnimationFrame=()=>{pending=null;};
  const voice={noteOn:()=>[],tick(){position++;return [];},noteOff:()=>[]};
  const stop=holdNote(keyboard,voice,60,assert.fail,{read:()=>position,display:v=>shown.push(v)});
  t.after(stop);
  assert.equal(position,3);
  assert.deepEqual(shown,[]);
  pending();
  assert.deepEqual(shown,[0]);
  keyboard.context.currentTime=0.034;
  pending();
  assert.deepEqual(shown,[0,2]);
  stop();
  assert.equal(pending,null);
  assert.deepEqual(shown,[0,2,undefined]);
});

test('Monaco suggests only matching Project paths and replaces the quoted argument',async()=>{
  const {pathSuggestions}=await import('./project/code_view.js');
  const paths=['/sfx/hit.sfx','/instruments/Lead.json','/examples/square-gb.js'];
  function complete(line){
    const at=line.indexOf('|'),text=line.replace('|','');
    return pathSuggestions(text,at+1,paths).map(({insertText,startColumn,endColumn})=>
      text.slice(0,startColumn-1)+insertText+text.slice(endColumn-1));
  }
  assert.deepEqual(complete('gb.setInstrument(CH1, "/ins|truments/Old.json")'),['gb.setInstrument(CH1, "/instruments/Lead.json")']);
  assert.deepEqual(complete("gb.playSfx('|')"),["gb.playSfx('/sfx/hit.sfx')"]);
  assert.deepEqual(complete('gb.instrument(|)'),['gb.instrument("/instruments/Lead.json")']);
  assert.deepEqual(complete('gb.playSfx("|'),['gb.playSfx("/sfx/hit.sfx"']);
  assert.deepEqual(complete('gb.setInstrument(|)'),[]);
  assert.deepEqual(complete('gb.noteOn(CH1, "|")'),[]);
});

for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  test(profile+' · converted JavaScript preserves all driver ticks and register writes',async t=>{
    const fs=newProject(profile),path='/sequences/main.seq';
    const {track,programs}=compileProject(fs,path);
    const next=streamApu(null,track,profile,programs);
    const {source,path:target}=convertSequence(fs,path);
    assert.equal(target,'/sequences/main.js');
    assert.match(source,/ch1\.NOTE\(/);
    fs.writeText(target,source);
    assert.equal(convertSequence(fs,path).path,'/sequences/main-2.js');
    fs.writeText(path,'invalid'); // No dependency on the original sequence at Run time.
    const ready=output(),runtime=projectRuntime(fs,ready,assert.fail);
    t.after(()=>runtime.stop());
    t.mock.timers.enable({apis:['setInterval']});
    await runtime.run(source);
    assert.ok(ready.nodes.length);
    for(let i=0;i<1000&&runtime.draining;i++){
      ready.context.currentTime+=.02;
      t.mock.timers.tick(20);
    }
    assert.equal(runtime.draining,false);
    const expected=[];
    let i=0;
    for(;;){
      const tick=next();
      expected.push(...tick.words);
      assert.ok(Math.abs(ready.nodes[i++].time-(.015+tick.sample/44100))<1e-9);
      if(tick.done)break;
    }
    assert.equal(i,ready.nodes.length);
    assert.deepEqual(ready.writes.filter(Number.isInteger),expected);
  });
}

test('Convert to JS preserves labels, signed shifts and holds. Stop cancels a loop',async t=>{
  const fs=newProject(),path='/sequences/main.seq';
  fs.writeText(path,fs.get(path).data.replace('NOTE C, 24\nEND',
    'loop: SHIFT -1\nNOTE C#, 24 ; comment\nHOLD 12\nSHIFT +1\nJUMP loop'));
  const {source}=convertSequence(fs,path);
  assert.match(source,/ch1.label\("loop"\);\nch1.SHIFT\(-1\);/);
  assert.match(source,/ch1.NOTE\("C#", 24\);/);
  const ready=output(),runtime=projectRuntime(fs,ready,assert.fail);
  t.after(()=>runtime.stop());
  await runtime.run(source);
  assert.ok(runtime.draining);
  await runtime.stop();
  assert.ok(ready.nodes.length&&ready.nodes.every(n=>n.stopped));
  assert.equal(runtime.sounding,false);
});

for(const profile of ['ffa','ffl1','ffl2','ffl3']){
  test(profile+' · converted SFX reproduces both channels, loops, lengths and register writes',async t=>{
    const fs=newProject(profile),path='/sfx/hit.sfx';
    const text=`CH1 LOOP 3
CH4 LOOP 256
CH1 2 27 91 FF 45 FE ; ignored comment
CH4 1 58 4B
CH1 1 00 C0 82 00 02
CH4 ENDLOOP
CH1 ENDLOOP
CH1 END`;
    fs.writeText(path,text);
    const script=convertEffect(fs,profile,path,text);
    assert.equal(script.path,'/sfx/hit.js');
    assert.match(script.source,/volume: 5, direction: "up", pace: 0, shift: 4, width: 7, divisor: 3/);
    assert.match(script.source,/loop: 256/);
    assert.ok(!script.source.includes('ignored comment'));
    t.mock.timers.enable({apis:['setInterval']});
    async function play(source){
      const ready=output(),runtime=projectRuntime(fs,ready,assert.fail);
      try{
        const done=runtime.run(source);
        await new Promise(r=>setImmediate(r));
        for(let i=0;i<500&&runtime.sounding;i++){
          ready.context.currentTime+=.012;
          t.mock.timers.tick(12);
        }
        assert.ok(!runtime.sounding);
        await done;
        assert.equal(ready.nodes.length,257);
        return ready.writes;
      }finally{await runtime.stop();}
    }
    const original=await play(header+'await gb.playSfx("/sfx/hit.sfx");');
    fs.writeText(path,'invalid');
    assert.deepEqual(await play(script.source),original);
  });
}

test('SFX conversion preserves stop-only and omitted channels, validates loops and protects drafts',()=>{
  const fs=newProject('ffl3');
  const {source,path}=convertEffect(fs,'ffl3','','CH4 END');
  assert.equal(path,'/sfx/effect.js');
  assert.match(source,/"END"/);
  assert.doesNotMatch(source,/ch1/);
  const stopped=codeEffect(fs,'ffl3',{ch4:['END']});
  assert.equal(stopped.pulse,null);
  assert.deepEqual(stopped.noise.bytes,Uint8Array.of(0));
  fs.writeText(path,source);
  assert.equal(convertEffect(fs,'ffl3','','CH1 END').path,'/sfx/effect-2.js');
  assert.throws(()=>convertEffect(fs,'ffl3','','CH1 INCOMPLETE'),/GBS ends/);
  assert.throws(()=>codeEffect(fs,'ffl3',{ch4:[{loop:'FOREVER'}]}),/Expected LOOP/);
  assert.throws(()=>codeEffect(fs,'ffa',{ch4:[{loop:1,ticks:5}]}),/Unsupported/);
  assert.throws(()=>codeEffect(fs,'ffa',{ch4:[{loop:3}]}),/Unclosed LOOP/);
});

test('Adventure · converted FOREVER repeats on the driver until Code stops',async t=>{
  const fs=newProject(),ready=output(),runtime=projectRuntime(fs,ready,assert.fail);
  t.mock.timers.enable({apis:['setInterval']});
  const {source}=convertEffect(fs,'ffa','','CH4 LOOP FOREVER\nCH4 1 91 32\nCH4 ENDLOOP');
  const done=runtime.run(source).catch(e=>{if(e.name!=='AbortError')throw e;});
  await new Promise(r=>setImmediate(r));
  for(let i=0;i<20;i++){
    ready.context.currentTime+=.012;
    t.mock.timers.tick(12);
  }
  assert.ok(runtime.sounding);
  assert.ok(ready.writes.filter(w=>w===0x1232).length>10);
  await runtime.stop();
  await done;
  assert.ok(ready.nodes.every(n=>n.stopped));
});
