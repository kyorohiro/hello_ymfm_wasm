import test from 'node:test';
import assert from 'node:assert/strict';
import {createSynthProject} from './synth_project.js';
import {createSynthCodeProject} from './synth_code_project.js';
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;

test('saved Code executes accepted entry, modules and files while preserving working drafts',async()=>{
  const project=createSynthProject(),context={};
  project.fs.writeText('/index.js','context.entry="saved";context.module=(await import("./lib.js")).value;context.data=await file("./data.txt");');
  project.fs.writeText('/lib.js','export const value="saved module";');project.fs.writeText('/data.txt','saved data');
  project.setAutoApply(false);
  project.fs.writeText('/index.js','throw Error("working entry ran");');
  project.fs.writeText('/lib.js','throw Error("working module ran");');project.fs.writeText('/data.txt','working data');
  const before=project.snapshot(),bridge=createSynthCodeProject(project,{version:'saved'});
  await new AsyncFunction('context',bridge.prepareSource('ignored working source'))(context);
  assert.deepEqual(context,{entry:'saved',module:'saved module',data:'saved data'});
  assert.equal(await bridge.readFile('/data.txt'),'saved data');assert.deepEqual(project.snapshot(),before);
  project.fs.writeText('/new.js','context.new=true;');
  assert.throws(()=>bridge.prepareSource('',{path:'/new.js'}),/Save.*before running/);
  project.saveFiles(['/new.js']);await new AsyncFunction('context',bridge.prepareSource('',{path:'/new.js'}))(context);
  assert.equal(context.new,true);delete globalThis.__tetoricaVirtualFiles;
});

test('Code reads current Files relatively as text, JSON and detached binary without changing instruments',async()=>{
  const project=createSynthProject(),bridge=createSynthCodeProject(project);
  project.fs.writeText('/code/data.json','{"note":"C4"}');project.fs.writeFile('/code/sample.bin',Uint8Array.of(3,7,255));
  const before=project.snapshot();
  assert.deepEqual(await bridge.readFile('./data.json',{type:'json'},{path:'/code/index.js'}),{note:'C4'});
  const bytes=new Uint8Array(await bridge.readFile('sample.bin',{type:'arrayBuffer'},{path:'/code/index.js'}));bytes.fill(0);
  assert.deepEqual(new Uint8Array(await bridge.readFile('sample.bin',{type:'arrayBuffer'},{path:'/code/index.js'})),Uint8Array.of(3,7,255));
  await assert.rejects(bridge.readFile('../../missing',{}, {path:'/code/index.js'}));assert.deepEqual(project.snapshot(),before);
});

test('Code entry and nested dynamic modules use the shared Playground Files resolver and snapshot',async()=>{
  const project=createSynthProject(),bridge=createSynthCodeProject(project),context={};
  project.fs.writeText('/index.js','kept');project.fs.writeText('/lib/note.json','{"note":"E4"}');
  project.fs.writeText('/lib/note.js','export const note=(await file("./note.json",{type:"json"})).note;');
  project.fs.writeText('/lib/melody.js','export const note=(await import("./note.js")).note;');
  const source=bridge.prepareSource('context.note=(await import("./lib/melody.js")).note; context.entry=await file("./index.js");');
  await new AsyncFunction('context','file',source)(context,()=>{throw Error('entry must use captured Files');});
  assert.deepEqual(context,{note:'E4',entry:'kept'});assert.equal(project.fs.get('/index.js').data,'kept');
  delete globalThis.__tetoricaVirtualFiles;
});

test('Missing or circular modules reject before execution and do not mutate Files',()=>{
  const project=createSynthProject(),bridge=createSynthCodeProject(project),before=project.snapshot();
  assert.throws(()=>bridge.prepareSource('await import("./missing.js")'),/not found/);assert.deepEqual(project.snapshot(),before);
  project.fs.writeText('/a.js','await import("./b.js")');project.fs.writeText('/b.js','await import("./a.js")');
  assert.throws(()=>bridge.prepareSource('await import("./a.js")'),/Circular/);
});

test('Code sample and midi locals do not shadow the optional host adapters during Files setup',async()=>{
  const project=createSynthProject(),bridge=createSynthCodeProject(project),context={},calls=[];
  project.fs.writeFile('/samples/tone.adpcm',Uint8Array.of(12,1,0,255));
  project.fs.writeText('/lib/load.js','const sample=new Uint8Array(await file("../samples/tone.adpcm",{type:"arrayBuffer"})); export {sample};');
  const hostSample={load:async(name,bytes)=>{calls.push([name,Array.from(new Uint8Array(bytes))]);return 'host sample';}},hostMidi={setFileReader(reader){this.reader=reader;}};
  const ps1={async loadADPCM(bytes,options){assert.equal(options.rootNote,'E3');return {id:7,bytes:Array.from(bytes)};}};
  const source=bridge.prepareSource(`
    const sample=await ps1.loadADPCM(new Uint8Array(await file("./samples/tone.adpcm",{type:"arrayBuffer"})),{rootNote:'E3'});
    const midi={local:true};
    context.sample=sample;context.midi=midi;context.module=Array.from((await import("./lib/load.js")).sample);
  `);
  try{
    await new AsyncFunction('context','ps1','sample','midi',source)(context,ps1,hostSample,hostMidi);
    assert.deepEqual(context,{sample:{id:7,bytes:[12,1,0,255]},midi:{local:true},module:[12,1,0,255]});
    assert.deepEqual(Array.from(new Uint8Array(await hostMidi.reader('/samples/tone.adpcm',{type:'arrayBuffer'}))),[12,1,0,255]);
    assert.equal(await hostSample.loadFile('/samples/tone.adpcm'),'host sample');assert.deepEqual(calls,[['/samples/tone.adpcm',[12,1,0,255]]]);
  }finally{delete globalThis.__tetoricaVirtualFiles;}
});

test('a saved UTF-8 Cassette script can run from bytes without accepting arbitrary binary data',async()=>{
  const project=createSynthProject(),context={};
  project.fs.writeFile('/index.js',new TextEncoder().encode('context.label="音";'));
  project.fs.writeFile('/bad.js',Uint8Array.of(255));
  project.fs.writeFile('/sample.bin',Uint8Array.of(65));
  project.setAutoApply(false);
  project.fs.writeText('/index.js','throw Error("unsaved");');
  const bridge=createSynthCodeProject(project,{version:'saved'});
  await new AsyncFunction('context',bridge.prepareSource(''))(context);
  assert.equal(context.label,'音');
  for(const path of ['/bad.js','/sample.bin'])assert.throws(()=>bridge.prepareSource('',{path}),TypeError);
});
