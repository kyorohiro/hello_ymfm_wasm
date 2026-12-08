import test from 'node:test';
import assert from 'node:assert/strict';
import {setupSynthFiles} from './synth_files.js';
import {createSynthProject,isPsgPresetPath,isPcmPresetPath} from './synth_project.js';
import {createPsgPreset,isPsgPreset,normalizePsgPreset} from './synth_psg_preset.js';
import {createPcmBuiltinPreset,createPcmPreset,isPcmPreset,normalizePcmPreset,PCM_ENCODING,PCM_MAX_FRAMES} from './synth_pcm.js';
import {createTestCycle,generateTestPcmWav} from '../synth-huc6280/test_pcm.js';

const mediaFile=(name,data)=>({name,size:data.byteLength,arrayBuffer:async()=>data.slice().buffer});

class Element {
  constructor(tag='div') {this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.attributes={};this.style={};this.listeners=new Map();this.hidden=false;this.open=false;this.value='';
    const names=new Set();this.classList={add:(...values)=>values.forEach(value=>names.add(value)),remove:value=>names.delete(value),toggle:(value,on)=>{on??=!names.has(value);on?names.add(value):names.delete(value);return on;},contains:value=>names.has(value)};}
  append(...children){for(const child of children){child.parentElement=this;this.children.push(child);}}
  appendChild(child){this.append(child);return child;}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(child=>child!==this);this.parentElement=null;}
  replaceChildren(...children){this.children=[];this.append(...children);}
  setAttribute(name,value){this.attributes[name]=String(value);if(name.startsWith('data-'))this.dataset[name.slice(5).replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase())]=String(value);}
  addEventListener(type,handler){if(!this.listeners.has(type))this.listeners.set(type,new Set());this.listeners.get(type).add(handler);}
  removeEventListener(type,handler){this.listeners.get(type)?.delete(handler);}
  matches(selector){
    if(selector.includes(','))return selector.split(',').some(value=>this.matches(value));
    const attr=selector.match(/\[([^\]]+)\]/)?.[1],tag=selector.match(/^[a-z]+/i)?.[0],name=selector.match(/\.([a-z-]+)/i)?.[1];
    return (!tag||this.tagName===tag.toUpperCase())&&(!name||this.className?.split(' ').includes(name))&&(!attr||(attr==='open'?this.open:Object.hasOwn(this.attributes,attr)));
  }
  querySelectorAll(selector){return this.children.flatMap(child=>[...(child.matches(selector)?[child]:[]),...child.querySelectorAll(selector)]);}
  querySelector(selector){return this.querySelectorAll(selector)[0]??null;}
  closest(selector){return this.matches(selector)?this:this.parentElement?.closest(selector)??null;}
  fire(type,target=this){const event={target,preventDefault(){},stopPropagation(){},stopImmediatePropagation(){},clientX:0,clientY:0};for(const handler of this.listeners.get(type)??[])handler(event);}
  click(){this.fire('click');}focus(){}blur(){}select(){}showModal(){this.open=true;}close(){this.open=false;}
}
const fm=()=>({algorithm:7,feedback:0,operators:Array.from({length:4},(_,i)=>({dt:0,multi:1,tl:i===3?16:127,rs:0,ar:31,am:false,d1r:0,d2r:0,sl:0,rr:15,ssg:0}))});
const tick=()=>new Promise(resolve=>queueMicrotask(resolve));
const deferred=()=>{let resolve;const promise=new Promise(yes=>{resolve=yes;});return{promise,resolve};};
async function until(check){const deadline=performance.now()+5000;do{if(check())return;await new Promise(resolve=>setImmediate(resolve));}while(performance.now()<deadline);assert.fail('operation did not reach expected state');}

function draftDatabase(store) {
  const control={connections:[],openCount:0,readCount:0,writeCount:0,commits:0,pending:[],holdWrites:0,failStarts:0,failReads:0};
  const events=target=>{
    const listeners=new Map();
    target.addEventListener=(name,handler)=>{if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(handler);};
    target.removeEventListener=(name,handler)=>listeners.get(name)?.delete(handler);
    target.emit=name=>{const event={target,preventDefault(){}};target['on'+name]?.(event);for(const handler of listeners.get(name)??[])handler(event);};
    return target;
  };
  const finish=(entry,abort=false,error=null)=>{
    if(entry.done)return;entry.done=true;
    const at=control.pending.indexOf(entry);if(at>=0)control.pending.splice(at,1);
    entry.db.transactions.delete(entry);
    if(abort){entry.transaction.error=error??new DOMException('Draft transaction aborted by a forced connection close.','AbortError');if(entry.request)entry.request.error=entry.transaction.error;entry.transaction.emit('abort');return;}
    if(entry.kind==='write'){store.saved=structuredClone(entry.value);control.commits++;}
    else {entry.request.result=structuredClone(store.saved);entry.request.onsuccess?.();}
    entry.transaction.emit('complete');
  };
  control.releaseWrite=()=>{const entry=control.pending.find(value=>value.kind==='write');assert(entry,'a write must be held');finish(entry);};
  control.closeSilently=(db=control.connections.at(-1))=>{db.closing=true;};
  control.forceClose=(db=control.connections.at(-1))=>{
    db.closing=true;
    for(const entry of [...db.transactions])queueMicrotask(()=>finish(entry,true));
    queueMicrotask(()=>db.emit('close'));
  };
  control.versionChange=(db=control.connections.at(-1))=>db.emit('versionchange');
  control.indexedDB={open(){
    control.openCount++;
    const db=events({closing:false,transactions:new Set(),objectStoreNames:{contains:()=>true},createObjectStore(){},close(){this.closing=true;}});
    db.transaction=()=>{
      if(db.closing||control.failStarts>0){if(control.failStarts>0)control.failStarts--;throw new DOMException('The database connection is closing.','InvalidStateError');}
      const transaction=events({error:null,abort(){const entry=[...db.transactions].find(value=>value.transaction===transaction);if(entry)finish(entry,true);}});
      transaction.objectStore=()=>({
        put(value){
          control.writeCount++;const entry={db,transaction,kind:'write',value:structuredClone(value),done:false};db.transactions.add(entry);
          if(control.holdWrites>0){control.holdWrites--;control.pending.push(entry);}else queueMicrotask(()=>finish(entry));
          return {result:'current'};
        },
        get(){
          control.readCount++;const request={result:undefined},entry={db,transaction,kind:'read',request,done:false};db.transactions.add(entry);
          if(control.failReads>0){control.failReads--;queueMicrotask(()=>finish(entry,true,new DOMException('Saved project could not be read.','UnknownError')));}
          else queueMicrotask(()=>finish(entry));
          return request;
        },
      });
      return transaction;
    };
    control.connections.push(db);
    const request={result:db};queueMicrotask(()=>{if(control.openCount===1)request.onupgradeneeded?.();request.onsuccess?.();});return request;
  }};
  return control;
}

function harness(store={saved:null,journal:new Map()},options={},indexedDBAvailable=true) {
  const globals=['document','window','indexedDB','localStorage','setTimeout','clearTimeout'],previous=new Map(globals.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
  const elements=new Map(),body=new Element('body'),editor=new Element();editor.className='synth-editor';body.append(editor);
  const byId=id=>{if(!elements.has(id)){const find=node=>node.id===id?node:node.children.map(find).find(Boolean),existing=find(body);if(existing)elements.set(id,existing);else{const item=new Element(id==='synthFileNameDialog'?'dialog':'div');item.id=id;elements.set(id,item);body.append(item);}}return elements.get(id);};
  const dialog=byId('synthFileNameDialog');for(const attr of ['data-file-name-confirm','data-file-name-cancel']){const button=new Element('button');button.setAttribute(attr,'');dialog.append(button);}
  const document={body,activeElement:null,getElementById:byId,createElement:tag=>new Element(tag),querySelector:selector=>body.querySelector(selector),addEventListener(){}};
  const window=new Element();window.innerWidth=1240;window.innerHeight=900;
  let timerId=0;const timers=new Map();
  globalThis.document=document;globalThis.window=window;
  globalThis.localStorage={getItem:key=>store.journal.get(key)??null,setItem:(key,value)=>store.journal.set(key,String(value)),removeItem:key=>store.journal.delete(key)};
  globalThis.setTimeout=(fn,delay)=>{timers.set(++timerId,{fn,delay});return timerId;};globalThis.clearTimeout=id=>timers.delete(id);
  const database=draftDatabase(store);globalThis.indexedDB=indexedDBAvailable?database.indexedDB:undefined;
  const project=createSynthProject(),patches={fm:fm(),psg:createPsgPreset({}),pcm:createPcmBuiltinPreset('sine')},ids={fm:'one-op-basic',psg:'psg-default',pcm:'pcm-sine'},messages=[],applied=[];
  let kind='fm';
  function applySnapshot(preset,id){applied.push(id);kind=isPcmPreset(preset)?'pcm':isPsgPreset(preset)?'psg':'fm';patches[kind]=kind==='pcm'?normalizePcmPreset(preset):kind==='psg'?normalizePsgPreset(preset):structuredClone(preset);ids[kind]=id;}
  const files=setupSynthFiles({project,getEditorKind:()=>kind,setEditorKind:value=>{kind=value;},getDefaultPresetId:value=>value==='pcm'?'pcm-sine':value==='psg'?'psg-default':'one-op-basic',
    getDefaultPreset:value=>value==='pcm'?createPcmBuiltinPreset('sine'):value==='psg'?createPsgPreset({}):fm(),
    getPresetKind:id=>/^pcm-(sine|triangle|saw|square)$/.test(id)?'pcm':null,
    getPreset:()=>structuredClone(patches[kind]),getPresetId:()=>ids[kind],applySnapshot,
    applyPreset:id=>id.startsWith('vfs:')?applySnapshot(project.readTone(id.slice(4)).preset,id):applySnapshot(/^pcm-(sine|triangle|saw|square)$/.test(id)?createPcmBuiltinPreset(id.slice(4)):id==='psg-default'?createPsgPreset({}):fm(),id),
    onSaved:path=>{ids[isPcmPresetPath(path)?'pcm':isPsgPresetPath(path)?'psg':'fm']='vfs:'+path;},onListChanged(){},onWorkspaceReplaced(){},stopAllNotes(){},setStatus:message=>messages.push(message),...options});
  async function idle(){for(let i=0;i<50;i++){await tick();if(editor.attributes['aria-busy']==='false')return;}assert.fail('file operation stayed busy');}
  async function action(name,path){
    if(path){const target=new Element('button');target.setAttribute('data-file-path',path);byId('synthFilesTree').fire('contextmenu',target);}
    const button=new Element('button');button.setAttribute('data-file-action',name);byId('synthFileContextMenu').fire('click',button);
    await idle();
  }
  async function rename(path,name){
    const target=new Element('button');target.setAttribute('data-file-path',path);byId('synthFilesTree').fire('contextmenu',target);
    const button=new Element('button');button.setAttribute('data-file-action','rename');byId('synthFileContextMenu').fire('click',button);
    for(let i=0;i<50&&!dialog.open;i++)await tick();assert(dialog.open);
    byId('synthFileNameInput').value=name;dialog.querySelector('[data-file-name-confirm]').click();await idle();
  }
  return {store,project,patches,ids,files,messages,applied,byId,action,rename,database,get kind(){return kind;},forceKind:value=>{kind=value;},
    runTimers(delay){for(const [id,value]of [...timers])if(value.delay===delay){timers.delete(id);value.fn();}},
    cleanup(){for(const [name,descriptor]of previous)descriptor?Object.defineProperty(globalThis,name,descriptor):delete globalThis[name];}};
}

// These scenarios exercise editing the selected file directly.
function directEditHarness(...args) {
  const h=harness(...args);
  const setting=h.byId('synthProtectFmPresets');
  setting.checked=false;setting.fire('change');
  return h;
}

test('FM edits protect the source, keep channel slots separate and preserve direct editing as a preference',async()=>{
  const h=harness();
  try {
    await h.files.ready;
    const setting=h.byId('synthProtectFmPresets');
    assert.equal(setting.checked,true);
    const original=h.project.createTone(fm(),'Original').path;
    await h.files.selectFile(original);
    h.patches.fm.feedback=5;h.files.markDirty();
    assert.equal(h.project.readTone(original).preset.feedback,0);
    assert.equal(h.project.readTone('/presets/auto.fm.json').preset.feedback,5);
    await h.files.setAutoApply(false);
    for(const channel of [0,1])h.files.saveChannelEdit(channel,{...fm(),feedback:channel+2});
    const ch1='/presets/ch1.fm.json',ch2='/presets/ch2.fm.json';
    assert.equal(h.project.readTone(ch1).preset.feedback,2);
    assert.equal(h.project.readTone(ch2).preset.feedback,3);
    assert.equal(h.project.savedFs.has(ch2),false);
    await h.files.saveCurrent();
    assert.equal(h.project.readTone(ch2,{version:'saved'}).preset.feedback,3);
    assert.equal(h.project.savedFs.has(ch1),false);
    const restored=createSynthProject();
    await restored.importCassette(h.project.exportCassette({includeWorkingState:true}));
    assert.deepEqual(restored.readTone(ch1).preset,h.project.readTone(ch1).preset);
    setting.checked=false;setting.fire('change');
    await h.files.selectFile(original);h.patches.fm.feedback=6;h.files.markDirty();
    assert.equal(h.project.readTone(original).preset.feedback,6);
  }finally{h.cleanup();}
  const next=harness(h.store);
  try{await next.files.ready;assert.equal(next.byId('synthProtectFmPresets').checked,false);}finally{next.cleanup();}
});

test('Save CH and paused Copy use the chosen FM format and restore the preference',async()=>{
  const h=harness();
  try {
    await h.files.ready;
    const select=h.byId('synthFmCaptureFormat');
    assert.equal(select.value,'fm.json');
    for(const format of ['fm.json','tfi','vgi']){
      select.value=format;select.fire('change');
      for(const action of ['saveFromPreset','createFromPreset']){
        assert(await h.files[action](fm(),action));
        const tone=h.project.readTone('/presets/'+action+'.'+format);
        assert.equal(tone.preset.operators[4].tl,16);
      }
    }
    assert(await h.files.saveFromPreset(createPcmBuiltinPreset('sine'),'Sample'));
    assert(h.project.fs.has('/presets/Sample.pcm.json'));
  }finally{h.cleanup();}
  const next=harness(h.store);
  try{await next.files.ready;assert.equal(next.byId('synthFmCaptureFormat').value,'vgi');}finally{next.cleanup();}
});

test('a playing FM observation can load author presets without enabling author Sync or chip-wide mode controls',async()=>{
  let observing=false,playing=false,stops=0;
  const h=harness(undefined,{isObserving:()=>observing,canEditObservation:()=>playing,
    canLoadWhileObserving:()=>playing,stopAllNotes:()=>{if(!playing)stops++;}});
  try {
    await until(()=>h.store.saved);
    const tone=h.project.createTone(fm(),'Shared sound');await h.files.selectFile(tone.path);
    const count=h.applied.length,stopCount=stops;
    observing=playing=true;h.files.refresh();
    assert.equal(h.byId('commonControls').inert,false);assert.equal(h.byId('operatorControls').inert,false);
    assert.equal(h.byId('channel3SpecialControls').inert,true);assert.equal(h.byId('synthFileSaveButton').disabled,false);
    assert.equal(h.byId('presetSelect').disabled,false);
    assert(await h.files.selectFile(tone.path),'an already selected preset is still applied to a song');
    assert.equal(h.applied.length,count+1);assert.equal(stops,stopCount,'host keeps automatic playback running');
    playing=false;h.files.refresh();
    assert.equal(h.byId('commonControls').inert,true);assert.equal(h.byId('presetSelect').disabled,true);
    assert.equal(await h.files.selectFile(tone.path),false,'paused observation retains independent audition');
  } finally {h.cleanup();}
});

function attachCode(h) {
  let path=null,mode='keyboard';const opened=[],changes=[],flushes=[];
  const controls={
    get activePath(){return path;},isCodeMode:()=>mode==='code',captureState:()=>({mode,path}),setBusy(){},
    async openFile(value){path=value;mode='code';opened.push(value);},
    async flush(){flushes.push(path);return true;},
    pathChanged(source,destination){changes.push([source,destination]);if(path===source||path?.startsWith(source+'/'))path=destination?destination+path.slice(source.length):null;},
    workspaceReplaced(){path=null;mode='keyboard';},getStarterCode:()=> '// Fresh starter Code\n',
    restoreState(state){path=state.path;mode=state.mode;},
  };
  h.files.setCodeControls(controls);return {controls,opened,changes,flushes};
}

test('portable CD audio import keeps live Code and the instrument, persists exact WAV/manifest bytes and supports Undo',async()=>{
  const reasons=[],h=harness(undefined,{onBeforeWorkspaceReplace:async({reason})=>{reasons.push(reason);}});
  try {
    await h.files.ready;const code=attachCode(h);
    h.project.fs.writeText('/index.js','// keep running\n');await h.files.selectFile('/index.js');
    const patch=structuredClone(h.patches.fm),applications=h.applied.length;
    const wav=generateTestPcmWav({cycle:createTestCycle(),duration:.1});
    const manifest=new TextEncoder().encode(JSON.stringify({tracks:[{number:2,file:'Track.wav',title:'Track'}]}));
    assert.deepEqual(await h.files.importMediaFiles([mediaFile('Track.wav',wav),mediaFile('Album.cdda.json',manifest)]),['/audio/Track.wav','/audio/Album.cdda.json']);
    assert.deepEqual(h.project.fs.get('/audio/Track.wav').data,wav);
    assert.equal(h.project.fs.get('/audio/Album.cdda.json').data,new TextDecoder().decode(manifest));
    assert.equal(code.controls.activePath,'/index.js');assert(code.controls.isCodeMode());
    assert.equal(h.applied.length,applications);assert.deepEqual(h.patches.fm,patch);
    assert(h.store.saved.project.files.some(file=>file.path==='/audio/Track.wav'));
    await h.action('undo');assert.deepEqual(reasons,['undo']);
    assert.equal(h.project.fs.has('/audio/Track.wav'),false);assert.equal(h.project.fs.get('/index.js').data,'// keep running\n');
  }finally{h.cleanup();}
});

test('CD audio import rejects invalid, duplicate and oversized batches without partially changing Files',async()=>{
  const h=harness();
  try {
    await h.files.ready;const before=h.project.snapshot(),wav=generateTestPcmWav({cycle:createTestCycle(),duration:.1});
    assert.deepEqual(await h.files.importMediaFiles([mediaFile('Track.wav',wav),mediaFile('bad.cdda.json',new TextEncoder().encode('{}'))]),[]);
    assert.deepEqual(h.project.snapshot(),before);
    assert.deepEqual(await h.files.importMediaFiles([mediaFile('Track.wav',wav),mediaFile('Track.wav',wav)]),[]);
    assert.deepEqual(h.project.snapshot(),before);
    assert.deepEqual(await h.files.importMediaFiles([{name:'Large.wav',size:16*1024*1024+1,arrayBuffer(){throw Error('Must not read oversized file');}}]),[]);
    assert.deepEqual(h.project.snapshot(),before);assert(h.messages.at(-1).includes('Open session WAVs'));
  }finally{h.cleanup();}
});

test('selecting each PCM builtin detaches the long active file before applying and preserves its draft and checkpoint in Normal and Code',async()=>{
  for(const running of [false,true])for(const shape of ['sine','triangle','saw','square']) {
    let stops=0;
    const h=harness(undefined,{canLoadWhileObserving:()=>running,stopAllNotes(){if(!running)stops++;}});
    try {
      await h.files.ready;
      const frames=9215,bytes=Buffer.from(Uint8Array.from({length:frames},(_,index)=>(index*13%127)|128));
      const long=createPcmPreset({sample:{name:'Long captured PCM',sampleRate:16276.041666666666,encoding:PCM_ENCODING,data:bytes.toString('base64')},
        settings:{rootNote:60,volume:56,loopStart:8960,loopEnd:frames}});
      assert(await h.files.createFromPreset(long,'Captured PCM'));
      const path=h.files.activeTonePath;
      h.patches.pcm.settings.volume=43;h.project.setAutoApply(false);h.files.markDirty();
      assert.equal(h.project.isToneModified(path),true,'the original saved baseline has a separate draft edit');
      const current=h.project.fs.get(path).data,checkpoint=h.project.savedFs.get(path).data;
      const count=h.project.listTones().length;
      let code;
      if(running){h.project.fs.writeText('/index.js','context.keep = 17;\n');code=attachCode(h);await h.files.selectFile('/index.js');}
      const stopCount=stops,id=`pcm-${shape}`;
      assert(await h.files.selectPreset(id));
      assert.equal(h.kind,'pcm');assert.equal(h.files.activeTonePath,null,'a builtin must not remain attached to the imported file');
      assert.equal(h.ids.pcm,id);assert.deepEqual(h.patches.pcm,createPcmBuiltinPreset(shape));
      assert.equal(h.project.listTones().length,count,'selection alone creates no file');
      assert.deepEqual(h.project.fs.get(path).data,current);assert.deepEqual(h.project.savedFs.get(path).data,checkpoint);
      if(running){assert.equal(stops,stopCount);assert.equal(code.controls.activePath,'/index.js');assert.equal(code.controls.isCodeMode(),true);}
      h.patches.pcm.settings.volume=29;h.project.setAutoApply(false);h.files.markDirty();
      assert.notEqual(h.files.activeTonePath,path,'editing the builtin uses a separate author draft');
      assert.deepEqual(h.project.fs.get(path).data,current);assert.deepEqual(h.project.savedFs.get(path).data,checkpoint);
      assert(await h.files.selectFile(path));
      assert.equal(h.patches.pcm.sample.data,long.sample.data);assert.equal(h.patches.pcm.settings.loopEnd,frames);
      assert.equal(h.patches.pcm.settings.loopStart,8960);assert.equal(h.patches.pcm.settings.volume,43,'reselection retrieves the prior parameter draft');
      assert.deepEqual(h.project.savedFs.get(path).data,checkpoint);
    }finally{h.cleanup();}
  }
});

test('reselecting the active FM / PSG / PCM Files preset reapplies its sound during Code, including Auto, without replacing the Code file',async()=>{
  for(const preset of [fm(),createPsgPreset({attenuation:7}),createPcmBuiltinPreset('triangle')])for(const route of ['file','preset']) {
    let running=false,stops=0;
    const h=harness(undefined,{isObserving:()=>false,canLoadWhileObserving:()=>running,stopAllNotes:()=>{if(!running)stops++;}});
    try {
      await h.files.ready;
      const tone=h.project.createTone(preset,'Shared author sound');
      assert(await h.files.selectFile(tone.path));const count=h.applied.length,stopCount=stops;
      assert(await h.files.selectFile(tone.path));assert.equal(h.applied.length,count,'Normal Auto keeps the current authoring sound when the file is already selected');
      h.project.fs.writeText('/index.js','// keep this running source\n');const code=attachCode(h);
      assert(await h.files.selectFile('/index.js'));running=true;
      const before=h.applied.length,bytes=h.project.fs.get(tone.path).data.slice();
      assert(await (route==='file'?h.files.selectFile(tone.path):h.files.selectPreset('vfs:'+tone.path)));
      assert.equal(h.applied.length,before+1,'Code Auto reselect must reach the explicit preset application');
      assert.equal(h.applied.at(-1),'vfs:'+tone.path);assert.equal(h.files.activeTonePath,tone.path);
      assert.equal(code.controls.activePath,'/index.js');assert.equal(code.controls.isCodeMode(),true);
      assert.equal(h.project.fs.get('/index.js').data,'// keep this running source\n');
      assert.deepEqual(h.project.fs.get(tone.path).data,bytes,'reselection never rewrites the preset');
      assert.equal(stops,stopCount+1,'only the Normal reselection before Run requested a stop');
      assert.deepEqual(h.store.saved.codeState,{mode:'code',path:'/index.js'});
    } finally {h.cleanup();}
  }
});

test('saving a physical CH appends a unique detached preset without loading it or changing Code, author files or selection',async()=>{
  let observing=false,stops=0;
  const h=harness(undefined,{isObserving:()=>observing,stopAllNotes(){stops++;}});
  try {
    await h.files.ready;await h.files.createFromPreset(fm(),'Author');
    h.patches.fm.feedback=5;h.project.setAutoApply(false);h.files.markDirty();
    const authorPath=h.files.activeTonePath;
    h.project.fs.writeText('/index.js','context.keep = 23;\n');
    const code=attachCode(h);await h.files.selectFile('/index.js');observing=true;
    const before=h.project.snapshot(),patches=structuredClone(h.patches),ids={...h.ids};
    const count=h.applied.length,stopCount=stops,flushes=code.flushes.length;
    const pcm=createPcmBuiltinPreset('triangle');pcm.settings.volume=39;pcm.settings.loopStart=17;
    const captures=[{...fm(),feedback:2},createPsgPreset({source:'noise',noiseType:'periodic',attenuation:4}),pcm];
    const paths=[];
    for(const preset of captures) {
      const prior=new Set(h.project.listTones().map(file=>file.path));
      const saving=h.files.saveFromPreset(preset,'Code CH');
      // The document owns its bytes before asynchronous persistence completes.
      if(isPcmPreset(preset))preset.sample.data=createPcmBuiltinPreset('sine').sample.data;
      assert.equal(await saving,true);
      const path=h.project.listTones().find(file=>!prior.has(file.path)).path;paths.push(path);
      assert.equal(h.files.activeTonePath,authorPath);assert.equal(h.project.selectedPath,'/index.js');
      assert.equal(h.kind,'fm');assert.deepEqual(h.patches,patches);assert.deepEqual(h.ids,ids);
      assert.equal(h.applied.length,count);assert.equal(stops,stopCount);assert.equal(code.flushes.length,flushes);
      assert.equal(code.controls.activePath,'/index.js');assert.equal(code.controls.isCodeMode(),true);
    }
    assert.deepEqual(paths,['/presets/Code CH.fm.json','/presets/Code CH.psg.json','/presets/Code CH.pcm.json']);
    assert.equal(h.project.readTone(paths[0]).preset.feedback,2);
    assert.equal(h.project.readTone(paths[1]).preset.settings.noiseType,'periodic');
    const stored=h.project.readTone(paths[2]).preset;
    assert.equal(stored.settings.volume,39);assert.equal(stored.settings.loopStart,17);
    assert.equal(stored.sample.data,createPcmBuiltinPreset('triangle').sample.data);
    assert.equal(await h.files.saveFromPreset({...fm(),feedback:6},'Code CH'),true);
    assert.equal(h.project.readTone('/presets/Code CH-2.fm.json').preset.feedback,6);
    assert.equal(h.project.readTone(paths[0]).preset.feedback,2);
    for(const file of before.files)assert.deepEqual(h.project.fs.get(file.path).data,file.data);
    assert.equal(h.store.saved.activeTonePath,authorPath);assert.equal(h.store.saved.project.selectedPath,'/index.js');
    assert.deepEqual(h.store.saved.codeState,{mode:'code',path:'/index.js'});
    assert.match(h.messages.at(-1),/Current sound and performance kept/);
    const countBefore=h.project.listEntries().length;
    assert.equal(await h.files.saveFromPreset({...pcm,version:999},'Invalid'),false);
    assert.equal(h.project.listEntries().length,countBefore,'invalid capture leaves no partial file');
  } finally {h.cleanup();}
});

test('a saved channel snapshot survives draft reload while retaining the previous author instrument',async()=>{
  const store={saved:null,journal:new Map()};let h=harness(store),authorPath;
  try {
    await h.files.ready;await h.files.createFromPreset({...fm(),feedback:5},'Author');authorPath=h.files.activeTonePath;
    assert(await h.files.saveFromPreset(createPcmBuiltinPreset('triangle'),'Normal-PCM-CH8'));
  }finally{h.cleanup();}
  h=harness(store);
  try {
    await h.files.ready;
    assert.equal(h.kind,'fm');assert.equal(h.files.activeTonePath,authorPath);assert.equal(h.project.selectedPath,authorPath);
    assert.equal(h.patches.fm.feedback,5);
    assert.equal(h.project.readTone('/presets/Normal-PCM-CH8.pcm.json').preset.sample.data,createPcmBuiltinPreset('triangle').sample.data);
  }finally{h.cleanup();}
});

test('Cassette import waits for Code fade before replacing files or applying a new authoring sound, and aborts stale retirement',async()=>{
  for(const completed of [true,false]) {
    const h=harness(),fade=deferred();
    try {
      await h.files.ready;await h.files.createFromPreset(fm(),'Current');
      h.project.fs.writeText('/index.js','// playing source');const code=attachCode(h);await h.files.selectFile('/index.js');
      const original=code.controls.workspaceReplaced;let retiring=0;
      code.controls.workspaceReplaced=async()=>{retiring++;const current=await fade.promise;if(current)original();return current;};
      const incoming=createSynthProject();incoming.writeTone('/presets/Incoming.vgi',{...fm(),feedback:5});
      incoming.fs.writeText('/index.js','// incoming source');const archive=incoming.exportCassette();
      const previous=h.project.snapshot(),before=h.applied.length;
      h.byId('cassetteImportInput').files=[{name:'Incoming.cassette.zip',arrayBuffer:async()=>new Uint8Array(archive).buffer}];
      h.byId('cassetteImportInput').fire('change');await until(()=>retiring===1);
      assert.equal(h.applied.length,before,'the current sound is not reprogrammed during the fade');
      assert.deepEqual(h.project.snapshot(),previous,'the current workspace stays available during the fade');
      fade.resolve(completed);await until(()=>h.byId('importCassetteButton').disabled===false);
      if(completed) {
        assert.equal(new TextDecoder().decode(h.project.fs.get('/index.js').data),'// incoming source');
        assert.equal(h.patches.fm.feedback,5);assert.equal(h.applied.length,before+1);
      }else {
        assert.deepEqual(h.project.snapshot(),previous,'a superseded Code view prevents the old import from committing');
        assert.equal(h.applied.length,before);
      }
    }finally{fade.resolve(false);await until(()=>h.byId('importCassetteButton').disabled===false);h.cleanup();}
  }
});

test('New Cassette confirmation can be canceled without flushing edits or retiring a performance',async()=>{
  let stops=0,beforeReplace=0;
  const h=harness(undefined,{stopAllNotes(){stops++;},onBeforeWorkspaceReplace(){beforeReplace++;}});
  try {
    await h.files.ready;await h.files.createFromPreset({...fm(),feedback:5},'Keep current');
    h.project.fs.writeText('/index.js','// keep this source\n');const code=attachCode(h);await h.files.selectFile('/index.js');
    const snapshot=h.project.snapshot(),saved=structuredClone(h.store.saved),identity=h.files.workspaceId,count=stops,flushes=code.flushes.length;
    let retired=0;code.controls.workspaceReplaced=()=>{retired++;};
    h.byId('newCassetteButton').click();assert.equal(h.byId('synthNewCassetteDialog').open,true);
    h.byId('synthNewCassetteCancel').click();assert.equal(h.byId('synthNewCassetteDialog').open,false);
    assert.deepEqual(h.project.snapshot(),snapshot);assert.deepEqual(h.store.saved,saved);assert.equal(h.files.workspaceId,identity);
    assert.equal(stops,count);assert.equal(beforeReplace,0);assert.equal(retired,0);assert.equal(code.flushes.length,flushes);
    assert.equal(code.controls.activePath,'/index.js');assert.equal(code.controls.isCodeMode(),true);
    h.byId('newCassetteButton').click();h.byId('synthNewCassetteDialog').fire('cancel');
    assert.equal(h.byId('synthNewCassetteDialog').open,false);assert.deepEqual(h.project.snapshot(),snapshot);
  }finally{h.cleanup();}
});

test('confirmed New Cassette resets all author editors and files, persists starter Code and supports Undo of the latest draft',async()=>{
  let beforeReplace=0;
  const h=harness(undefined,{onBeforeWorkspaceReplace(){beforeReplace++;}});
  try {
    await h.files.ready;
    await h.files.createFromPreset({...fm(),feedback:5},'Old FM');const oldFm=h.files.activeTonePath;
    await h.files.createFromPreset(createPsgPreset({attenuation:4}),'Old PSG');const oldPsg=h.files.activeTonePath;
    const pcm=createPcmBuiltinPreset('triangle');pcm.settings.volume=37;await h.files.createFromPreset(pcm,'Old PCM');const oldPcm=h.files.activeTonePath;
    h.project.fs.writeText('/index.js','// last saved source\n');h.project.fs.writeText('/notes.txt','keep this note');
    h.project.fs.writeBinary('/vgm/old.vgm',new Uint8Array([0x56,0x67,0x6d,0x20]));h.project.fs.writeText('/.git/config','[core]\n');
    const code=attachCode(h);await h.files.selectFile('/index.js');
    code.controls.flush=async()=>{code.flushes.push('/index.js');h.project.fs.writeText('/index.js','// latest editor draft\n');return true;};
    const oldIdentity=h.files.workspaceId;
    h.byId('newCassetteButton').click();h.byId('synthNewCassetteCreate').click();await until(()=>h.byId('newCassetteButton').disabled===false);
    const fresh=h.project.snapshot();
    assert.equal(beforeReplace,1);assert.notEqual(h.files.workspaceId,oldIdentity);assert.equal(h.project.cassetteName,'cassette');
    assert.deepEqual(fresh.files.map(file=>file.path).sort(),['/examples/cdda.js','/examples/ch3-special.js','/examples/ch6-dac.js','/examples/psg-tone3-noise.js','/examples/pwm-stereo.js','/examples/rf5c164-loop.js','/examples/round-start.js','/examples/timed-operators.js','/index.js','/vgm/CH6 Relay - FM DAC and Stereo PWM.vgm']);
    assert.equal(h.project.fs.get('/index.js').data,'// Fresh starter Code\n');
    assert.equal(h.kind,'fm');assert.equal(h.files.activeTonePath,null);assert.equal(h.files.dirty,false);
    assert.deepEqual(h.patches.fm,fm());assert.deepEqual(h.patches.psg,normalizePsgPreset(createPsgPreset({})));assert.deepEqual(h.patches.pcm,normalizePcmPreset(createPcmBuiltinPreset('sine')));
    assert.equal(h.ids.fm,'one-op-basic');assert.equal(h.ids.psg,'psg-default');assert.equal(h.ids.pcm,'pcm-sine');
    assert.deepEqual(h.store.saved.project,fresh);assert.deepEqual(h.store.saved.codeState,{mode:'keyboard',path:null});
    assert.deepEqual(Object.keys(h.store.saved.editorContexts).sort(),['fm','pcm','psg']);
    assert.equal(h.byId('synthNewCassetteDialog').open,false);assert.match(h.messages.at(-1),/New Cassette created/);
    code.controls.flush=async()=>true;
    await h.action('undo');
    assert.equal(h.project.fs.get('/index.js').data,'// latest editor draft\n');assert(h.project.fs.has('/notes.txt'));assert(h.project.fs.has('/vgm/old.vgm'));assert(h.project.fs.has('/.git/config'));
    assert.equal(h.kind,'pcm');assert.equal(h.files.activeTonePath,oldPcm);assert.equal(h.patches.pcm.settings.volume,37);
    assert.equal(code.controls.activePath,'/index.js');assert.equal(code.controls.isCodeMode(),true);
    assert(await h.files.switchEditor('fm'));assert.equal(h.files.activeTonePath,oldFm);assert.equal(h.patches.fm.feedback,5);
    assert(await h.files.switchEditor('psg'));assert.equal(h.files.activeTonePath,oldPsg);assert.equal(h.patches.psg.settings.attenuation,4);
  }finally{h.cleanup();}
});

test('New Cassette waits for Code retirement before replacing the current workspace and aborts stale retirement',async()=>{
  for(const completed of [true,false]) {
    const h=harness(),fade=deferred();
    try {
      await h.files.ready;await h.files.createFromPreset({...fm(),feedback:6},'Keep until retired');
      h.project.fs.writeText('/index.js','// playing source\n');const code=attachCode(h);await h.files.selectFile('/index.js');
      const original=code.controls.workspaceReplaced;let retiring=0;
      code.controls.workspaceReplaced=async()=>{retiring++;if(await fade.promise){original();return true;}return false;};
      const before=h.project.snapshot(),count=h.applied.length,identity=h.files.workspaceId;
      const creating=h.files.newCassette();await until(()=>retiring===1);
      assert.deepEqual(h.project.snapshot(),before);assert.equal(h.applied.length,count);assert.equal(h.files.workspaceId,identity);
      fade.resolve(completed);assert.equal(await creating,completed);
      if(completed){assert.equal(h.project.fs.get('/index.js').data,'// Fresh starter Code\n');assert.equal(h.patches.fm.feedback,0);}
      else {assert.deepEqual(h.project.snapshot(),before);assert.equal(h.applied.length,count);assert.equal(h.files.workspaceId,identity);assert.equal(code.controls.activePath,'/index.js');}
    }finally{fade.resolve(false);await until(()=>h.byId('newCassetteButton').disabled===false);h.cleanup();}
  }
});

test('Export current & create backs up the latest Code and opaque project files before starting a fresh Cassette',async()=>{
  const h=harness(),createUrl=URL.createObjectURL,revokeUrl=URL.revokeObjectURL;let backup;
  URL.createObjectURL=blob=>{backup=blob;return 'blob:new-cassette-backup';};URL.revokeObjectURL=()=>{};
  try {
    await h.files.ready;await h.files.createFromPreset({...fm(),feedback:2},'Backed up FM');
    h.project.fs.writeText('/index.js','// old source\n');h.project.fs.writeBinary('/samples/opaque.bin',new Uint8Array([0,128,255]));
    const code=attachCode(h);await h.files.selectFile('/index.js');
    code.controls.flush=async()=>{h.project.fs.writeText('/index.js','// latest backup source\n');return true;};
    assert.equal(await h.files.newCassette({exportCurrent:true}),true);assert(backup instanceof Blob);
    const restored=createSynthProject();await restored.importCassette(new Uint8Array(await backup.arrayBuffer()),{name:'backup.cassette.zip'});
    assert.equal((typeof restored.fs.get('/index.js').data==='string'?restored.fs.get('/index.js').data:new TextDecoder().decode(restored.fs.get('/index.js').data)),'// latest backup source\n');
    assert.deepEqual(restored.fs.get('/samples/opaque.bin').data,new Uint8Array([0,128,255]));
    assert.equal(restored.listTones().length,1);assert.equal(restored.readTone(restored.listTones()[0].path).preset.feedback,2);
    assert.equal(h.project.fs.get('/index.js').data,'// Fresh starter Code\n');assert.equal(h.project.fs.has('/samples/opaque.bin'),false);
  }finally{URL.createObjectURL=createUrl;URL.revokeObjectURL=revokeUrl;h.cleanup();}
});

test('Cassette export keeps the latest Code and modified instrument when IndexedDB is unavailable or cannot save',async()=>{
  for(const storageAvailable of [false,true]) {
    const h=directEditHarness(undefined,{},storageAvailable),createUrl=URL.createObjectURL,revokeUrl=URL.revokeObjectURL;let exported;
    URL.createObjectURL=blob=>{exported=blob;return 'blob:cassette-recovery';};URL.revokeObjectURL=()=>{};
    try {
      await h.files.ready;await h.files.createFromPreset({...fm(),feedback:2},'Recovery instrument');
      const path=h.files.activeTonePath;h.patches.fm.feedback=7;h.project.setAutoApply(false);h.files.markDirty();
      h.project.fs.writeText('/index.js','// previously stored source\n');const code=attachCode(h);await code.controls.openFile('/index.js');
      const flushOptions=[];code.controls.flush=async options=>{
        flushOptions.push(options);h.project.fs.writeText('/index.js','// latest unsaved editor source\n');
        if(options?.persist!==false)await h.files.persistCode();
        return true;
      };
      const writes=h.database.writeCount,saved=structuredClone(h.store.saved),identity=h.files.workspaceId;
      if(storageAvailable)h.database.failStarts=2;
      h.byId('exportCassetteButton').click();await until(()=>h.byId('exportCassetteButton').disabled===false);
      assert(exported instanceof Blob,'export must remain available as the draft recovery path');
      assert.deepEqual(flushOptions,[{persist:false}]);assert.equal(h.database.writeCount,writes);assert.deepEqual(h.store.saved,saved);
      assert.equal(h.files.workspaceId,identity);assert.equal(h.files.activeTonePath,path);assert.equal(code.controls.activePath,'/index.js');assert.equal(code.controls.isCodeMode(),true);
      const restored=createSynthProject();await restored.importCassette(new Uint8Array(await exported.arrayBuffer()),{name:'recovery.cassette.zip'});
      assert.equal(restored.readTone(path).preset.feedback,7);
      assert.equal(restored.fs.get('/index.js').data,'// latest unsaved editor source\n');
      assert.match(h.messages.at(-1),/^Exported cassette\.cassette\.zip\./);
    }finally{URL.createObjectURL=createUrl;URL.revokeObjectURL=revokeUrl;h.cleanup();}
  }
});

test('a fresh Cassette reload retains defaults, its new identity and stopped Code display',async()=>{
  const store={saved:null,journal:new Map()};let h=harness(store),identity;
  try {
    await h.files.ready;await h.files.createFromPreset({...fm(),feedback:7},'Old discarded preset');
    const code=attachCode(h);h.project.fs.writeText('/index.js','// old source\n');await h.files.selectFile('/index.js');
    assert.equal(await h.files.newCassette(),true);identity=h.files.workspaceId;assert.equal(code.controls.isCodeMode(),false);
  }finally{h.cleanup();}
  h=harness(store);
  try {
    await h.files.ready;
    assert.equal(h.files.workspaceId,identity);assert.equal(h.project.cassetteName,'cassette');assert.equal(h.kind,'fm');assert.equal(h.files.activeTonePath,null);
    assert.equal(h.ids.fm,'one-op-basic');assert.equal(h.patches.fm.feedback,0);assert.equal(h.project.listTones().length,0);
    assert.equal(h.project.fs.get('/index.js').data,'// Fresh starter Code\n');assert(h.project.fs.has('/examples/timed-operators.js'));
    assert.deepEqual(h.files.getCodeState(),{mode:'keyboard',path:null});
    assert(await h.files.switchEditor('psg'));assert.equal(h.ids.psg,'psg-default');assert.deepEqual(h.patches.psg,normalizePsgPreset(createPsgPreset({})));
    assert(await h.files.switchEditor('pcm'));assert.equal(h.ids.pcm,'pcm-sine');assert.deepEqual(h.patches.pcm,normalizePcmPreset(createPcmBuiltinPreset('sine')));
  }finally{h.cleanup();}
});

test('New Cassette preserves the current workspace when its latest draft cannot be protected before retirement',async()=>{
  let retired=0,beforeReplace=0;
  const h=harness(undefined,{onBeforeWorkspaceReplace(){beforeReplace++;}});
  try {
    await h.files.ready;await h.files.createFromPreset({...fm(),feedback:6},'Keep on failure');
    h.project.fs.writeText('/index.js','// latest source\n');const code=attachCode(h);await h.files.selectFile('/index.js');
    const before=h.project.snapshot(),saved=structuredClone(h.store.saved),identity=h.files.workspaceId;
    code.controls.workspaceReplaced=()=>{retired++;return true;};h.database.failStarts=2;
    assert.equal(await h.files.newCassette(),false);
    assert.equal(retired,0);assert.equal(beforeReplace,0);assert.deepEqual(h.project.snapshot(),before);assert.deepEqual(h.store.saved,saved);assert.equal(h.files.workspaceId,identity);
    assert.equal(code.controls.activePath,'/index.js');assert.equal(h.patches.fm.feedback,6);assert.match(h.messages.at(-1),/Previous project kept/);
  }finally{h.cleanup();}
});

test('a failed fresh Cassette save rolls back files, author state, Code display and workspace identity without replacing the durable draft',async()=>{
  let h;h=harness(undefined,{onBeforeWorkspaceReplace(){h.database.failStarts=2;}});
  try {
    await h.files.ready;await h.files.createFromPreset(createPsgPreset({attenuation:3}),'Keep hidden PSG');
    const pcm=createPcmBuiltinPreset('triangle');pcm.settings.volume=39;await h.files.createFromPreset(pcm,'Keep hidden PCM');
    await h.files.createFromPreset({...fm(),feedback:3},'Restore after failed save');
    h.project.fs.writeText('/index.js','// keep source\n');const code=attachCode(h);await h.files.selectFile('/index.js');h.files.setVisible(false);
    const before=h.project.snapshot(),identity=h.files.workspaceId,active=h.files.activeTonePath,patches=structuredClone(h.patches),ids={...h.ids};
    h.byId('newCassetteButton').click();assert.equal(await h.files.newCassette(),false);
    assert.deepEqual(h.project.snapshot(),before);assert.deepEqual(h.store.saved.project,before);assert.equal(h.files.workspaceId,identity);assert.equal(h.files.activeTonePath,active);
    assert.equal(h.patches.fm.feedback,3);assert.equal(h.ids.fm,'vfs:'+active);assert.equal(h.files.isVisible(),false);
    assert.deepEqual(h.patches,patches);assert.deepEqual(h.ids,ids);
    assert.equal(code.controls.activePath,'/index.js');assert.equal(code.controls.isCodeMode(),true);assert.equal(h.byId('synthNewCassetteDialog').open,true);
    assert.deepEqual(h.store.saved.codeState,{mode:'code',path:'/index.js'});assert.match(h.messages.at(-1),/Previous project kept/);
    assert.equal(await h.files.persistCode(),true,'the rolled back workspace remains editable and savable');
  }finally{h.cleanup();}
});

test('Undo waits for Code retirement before restoring a workspace and its authoring snapshot',async()=>{
  const h=harness(),fade=deferred();
  try {
    await h.files.ready;await h.files.createFromPreset(fm(),'Current');
    h.project.fs.writeText('/index.js','// playing source');h.project.fs.writeText('/removed.js','// restore me');
    const code=attachCode(h);await h.files.selectFile('/index.js');await h.action('delete','/removed.js');
    const original=code.controls.workspaceReplaced;let retiring=0;
    code.controls.workspaceReplaced=async()=>{retiring++;await fade.promise;original();return true;};
    const before=h.applied.length;h.byId('synthFileUndoButton').click();await until(()=>retiring===1);
    assert.equal(h.applied.length,before);assert.equal(h.project.fs.has('/removed.js'),false);
    fade.resolve();await until(()=>h.byId('importCassetteButton').disabled===false);
    assert(h.project.fs.has('/removed.js'));assert.equal(h.applied.length,before+1);
    assert.equal(code.controls.activePath,'/index.js');assert.equal(code.controls.isCodeMode(),true);
  }finally{fade.resolve();await until(()=>h.byId('importCassetteButton').disabled===false);h.cleanup();}
});

test('programmatic Files visibility follows the same layout and accessibility state as its toggle',async()=>{
  const h=harness();
  try {
    await h.files.ready;
    await h.files.createFromPreset(fm(),'Keep FM');const tone=h.files.activeTonePath;
    h.files.setVisible(false);
    assert.equal(h.files.isVisible(),false);assert.equal(h.byId('synthFilesPanel').hidden,true);
    assert.equal(h.byId('synthFilesToggle').attributes['aria-expanded'],'false');
    assert(!h.byId('synthWorkspace').classList.contains('has-files'));
    h.files.setVisible(true);
    assert.equal(h.files.isVisible(),true);assert.equal(h.byId('synthFilesPanel').hidden,false);
    assert.equal(h.byId('synthFilesToggle').attributes['aria-expanded'],'true');
    assert(h.byId('synthWorkspace').classList.contains('has-files'));
    assert(h.byId('synthFilesToggle').classList.contains('is-selected'));
    assert.equal(h.files.activeTonePath,tone,'opening Files does not select or apply another instrument');
    await h.files.persistCode();assert.equal(h.store.saved.filesVisible,true);
    h.byId('synthFilesToggle').click();assert.equal(h.files.isVisible(),false);
    assert.equal(h.byId('synthFilesToggle').attributes['aria-expanded'],'false');
  }finally{h.cleanup();}
});

test('JavaScript selection and Save retain the active instrument and preserve existing entry-point source',async()=>{
  const h=harness();
  try {
    await h.files.ready;await h.files.createFromPreset(fm(),'Keep FM');const tone=h.files.activeTonePath,bytes=h.project.fs.get(tone).data.slice();
    const code=attachCode(h);h.project.fs.writeText('/index.js','// Existing author source\n');
    await h.files.selectFile('/index.js');assert.equal(h.files.activeTonePath,tone);
    assert.deepEqual(code.opened,['/index.js']);assert.equal(h.byId('synthFileSaveButton').textContent,'Save');
    await h.action('sync');assert.equal(code.flushes.at(-1),'/index.js');
    assert.deepEqual(h.project.fs.get(tone).data,bytes);assert.equal(h.project.fs.get('/index.js').data,'// Existing author source\n');
    await h.files.importInstruments([{name:'index.js',data:'// Imported second script\n'}]);
    assert.equal(h.project.fs.get('/index.js').data,'// Existing author source\n');
    assert.equal(h.project.fs.get('/index-2.js').data,'// Imported second script\n');
    assert.equal(code.controls.activePath,'/index-2.js');assert.equal(h.files.activeTonePath,tone);
    assert.deepEqual(h.store.saved.codeState,{mode:'code',path:'/index-2.js'});
  }finally{h.cleanup();}
});

test('Save shows transient feedback for the selected file with one Discard control and no mode-status label',async()=>{
  const h=harness();
  try {
    await h.files.ready;await h.files.createFromPreset(fm(),'Keep author instrument');
    h.project.fs.writeText('/index.js','// authored Code\n');const code=attachCode(h);await h.files.selectFile('/index.js');
    assert.equal(h.byId('synthFileDirty').textContent,'');assert.equal(h.byId('synthFileDirty').title,'');
    assert.equal(h.byId('synthFileRevertButton').hidden,false);assert.equal(h.byId('synthFileRevertButton').disabled,true);
    await h.action('sync');
    assert.equal(code.flushes.at(-1),'/index.js');assert.equal(h.byId('synthFileSaveButton').textContent,'✓ Saved');
    assert.equal(h.byId('synthFileSaveButton').dataset.feedback,'success');assert.equal(h.byId('synthSyncAnnouncement').textContent,'Saved /index.js.');
    h.runTimers(1800);assert.equal(h.byId('synthFileSaveButton').textContent,'Save');assert.equal(h.byId('synthFileSaveButton').dataset.feedback,undefined);
    await h.action('sync');assert.equal(h.byId('synthFileSaveButton').textContent,'✓ Saved');
    h.project.fs.writeText('/index.js','// newer Code after Save\n');
    assert.equal(h.byId('synthFileSaveButton').textContent,'Save');assert.equal(h.byId('synthFileSaveButton').dataset.feedback,undefined);
    await h.action('sync');h.project.fs.writeText('/next.js','// another file\n');await h.files.selectFile('/next.js');
    assert.equal(h.byId('synthFileSaveButton').textContent,'Save','a different file cannot inherit the previous save feedback');
    code.controls.restoreState({mode:'keyboard',path:'/next.js'});h.files.refresh();
    assert.equal(h.byId('synthFileRevertButton').hidden,false);assert.equal(h.byId('synthFileSaveButton').textContent,'Save');assert.equal(h.byId('synthFileDirty').title,'');
    h.patches.fm.feedback=4;h.project.setAutoApply(false);h.files.markDirty();assert.equal(h.byId('synthFileRevertButton').disabled,false);
    await h.action('sync');assert.equal(h.byId('synthFileSaveButton').textContent,'✓ Saved');assert.equal(h.byId('synthFileRevertButton').disabled,true);
  }finally{h.cleanup();}
});

test('Code Save never reports success when the editor flush returns false or rejects',async()=>{
  const h=harness();
  try {
    await h.files.ready;h.project.fs.writeText('/index.js','// retained source\n');const code=attachCode(h);await h.files.selectFile('/index.js');
    await h.action('sync');assert.equal(h.byId('synthFileSaveButton').textContent,'✓ Saved');
    code.controls.flush=async()=>false;await h.action('sync');
    assert.equal(h.byId('synthFileSaveButton').textContent,'Save');assert.equal(h.byId('synthFileSaveButton').dataset.feedback,undefined);
    assert.equal(h.messages.at(-1),'File save was not completed.');
    code.controls.flush=async()=>{throw Error('Draft save rejected');};await h.action('sync');
    assert.equal(h.byId('synthFileSaveButton').textContent,'Save');assert.equal(h.byId('synthFileSaveButton').dataset.feedback,undefined);
    assert.match(h.messages.at(-1),/Draft save rejected/);assert.equal(h.project.fs.get('/index.js').data,'// retained source\n');
  }finally{h.cleanup();}
});

test('code rename, delete and Undo remap its editor independently and restore the saved code path after reload',async()=>{
  const store={saved:null,journal:new Map()},h=harness(store);
  try {
    await h.files.ready;await h.files.createFromPreset(fm(),'Keep FM');const tone=h.files.activeTonePath;
    h.project.fs.writeText('/index.js','context.count = 1;\n');const code=attachCode(h);
    await h.files.selectFile('/index.js');await h.rename('/index.js','melody.js');
    assert.equal(code.controls.activePath,'/melody.js');assert.equal(h.files.activeTonePath,tone);
    assert.deepEqual(code.changes,[['/index.js','/melody.js']]);
    await h.action('delete','/melody.js');assert.equal(code.controls.activePath,null);assert(!h.project.fs.has('/melody.js'));
    await h.action('undo');assert.equal(code.controls.activePath,'/melody.js');assert(h.project.fs.has('/melody.js'));
    assert.equal(h.files.activeTonePath,tone);
    await h.files.persistCode();
  }finally{h.cleanup();}
  const restored=harness(store);
  try {
    await restored.files.ready;assert.deepEqual(restored.files.getCodeState(),{mode:'code',path:'/melody.js'});
    assert.equal(restored.project.fs.get('/melody.js').data,'context.count = 1;\n');
    assert.match(restored.files.activeTonePath,/Keep FM\.fm\.json$/);
  }finally{restored.cleanup();}
});

test('FM and PSG editor contexts keep independent files, patches and shared Sync/Revert checkpoints',async()=>{
  const h=directEditHarness();
  try {
    await h.files.ready;assert.equal(await h.files.createFromPreset(fm(),'Keep FM'),true);const fmPath=h.files.activeTonePath;
    const original=h.project.fs.get(fmPath).data.slice();
    assert.equal(await h.files.switchEditor('psg'),true);h.patches.psg.settings.attenuation=9;h.project.setAutoApply(false);h.files.markDirty();
    const psgPath=h.files.activeTonePath;assert.match(psgPath,/\.psg\.json$/);assert.deepEqual(h.project.fs.get(fmPath).data,original);
    assert.equal(await h.files.switchEditor('fm'),true);assert.equal(h.files.activeTonePath,fmPath);
    h.patches.fm.feedback=4;h.project.setAutoApply(false);h.files.markDirty();
    assert.equal(h.project.readTone(psgPath).preset.settings.attenuation,9);
    assert.equal(await h.files.switchEditor('psg'),true);assert.equal(h.files.activeTonePath,psgPath);assert.equal(h.patches.psg.settings.attenuation,9);
    await h.action('sync');assert.equal(h.project.isToneModified(psgPath),false);
    h.patches.psg.settings.attenuation=2;h.project.setAutoApply(false);h.files.markDirty();assert.equal(h.project.isToneModified(psgPath),true);
    await h.action('revert');assert.equal(h.patches.psg.settings.attenuation,9);assert.equal(h.project.readTone(fmPath).preset.feedback,4);
    assert.equal(h.project.fs.has(psgPath+'.synth.json'),false,'PSG stays one typed document');
    assert.equal(h.byId('synthPsgSettings').inert,false);assert.equal(h.byId('synthPsgPresetSelect').disabled,false);
  } finally {h.cleanup();}
});

test('inactive editor paths follow rename and Undo, and deleted documents cannot retain stale save targets',async()=>{
  const h=harness();
  try {
    await h.files.ready;await h.files.createFromPreset(fm(),'Keep FM');const fmPath=h.files.activeTonePath;
    await h.files.createFromPreset(createPsgPreset({attenuation:8}),'Noise');const psgPath=h.files.activeTonePath;
    await h.rename(fmPath,'Renamed.fm.json');assert.equal(h.kind,'psg');
    assert.equal(await h.files.switchEditor('fm'),true);assert.equal(h.files.activeTonePath,'/presets/Renamed.fm.json');
    assert.equal(h.ids.fm,'vfs:/presets/Renamed.fm.json');assert.equal(h.project.fs.has(fmPath),false);
    await h.action('delete',psgPath);assert.equal(h.project.fs.has(psgPath),false);
    await h.action('undo');assert.equal(h.project.fs.has(psgPath),true);
    assert.equal(await h.files.switchEditor('psg'),true);assert.equal(h.files.activeTonePath,psgPath);assert.equal(h.patches.psg.settings.attenuation,8);
    await h.action('delete',psgPath);assert.equal(h.kind,'psg');assert.equal(h.files.activeTonePath,null);assert.equal(h.ids.psg,'psg-default');
    assert.equal(h.project.fs.has('/presets/Renamed.fm.json'),true);
  } finally {h.cleanup();}
});

test('draft reload restores both editor contexts and older records still restore their original FM instrument',async()=>{
  const store={saved:null,journal:new Map()};let h=harness(store);
  let fmPath,psgPath;
  try {
    await h.files.ready;await h.files.createFromPreset({...fm(),feedback:3},'FM');fmPath=h.files.activeTonePath;
    await h.files.createFromPreset(createPsgPreset({noiseType:'periodic',source:'noise'}),'PSG');psgPath=h.files.activeTonePath;
    assert.equal(store.saved.editorKind,'psg');assert.equal(store.saved.editorContexts.fm.activeTonePath,fmPath);
  } finally {h.cleanup();}
  h=harness(store);
  try {
    await h.files.ready;assert.equal(h.kind,'psg');assert.equal(h.files.activeTonePath,psgPath);
    assert.equal(h.patches.psg.settings.noiseType,'periodic');await h.files.switchEditor('fm');
    assert.equal(h.files.activeTonePath,fmPath);assert.equal(h.patches.fm.feedback,3);
    const legacy={project:h.project.snapshot(),activeTonePath:fmPath,workspaceId:'legacy-draft',generation:1,filesVisible:true};store.saved=legacy;store.journal.clear();
  } finally {h.cleanup();}
  h=harness(store);
  try {await h.files.ready;assert.equal(h.kind,'fm');assert.equal(h.files.activeTonePath,fmPath);assert.equal(h.patches.fm.feedback,3);}
  finally {h.cleanup();}
});

test('bad PSG documents and stale cross-kind callbacks never replace or overwrite the current FM instrument',async()=>{
  const h=harness();
  try {
    await h.files.ready;await h.files.createFromPreset(fm(),'Protected FM');const path=h.files.activeTonePath,bytes=h.project.fs.get(path).data.slice();
    const bad='/presets/Bad.psg.json';h.project.fs.writeFiles([{path:bad,type:'text',data:JSON.stringify({version:1,kind:'tetorica-sega-psg',settings:{source:'tone',attenuation:16,noiseType:'white',noiseRate:'medium'}})}]);
    assert.equal(await h.files.selectFile(bad),false);assert.equal(h.kind,'fm');assert.equal(h.files.activeTonePath,path);
    assert.deepEqual(h.project.fs.get(path).data,bytes);
    h.forceKind('psg');h.patches.psg.settings.attenuation=1;h.project.setAutoApply(false);h.files.markDirty();
    assert.deepEqual(h.project.fs.get(path).data,bytes,'a delayed edit cannot write a PSG document into an FM file');
    assert(h.messages.some(message=>message.includes('editor and active file differ')));
  } finally {h.cleanup();}
});

test('the immediate PSG recovery journal restores the latest edit and keeps the other editor context',async()=>{
  const store={saved:null,journal:new Map()};let h=harness(store),fmPath,psgPath;
  try {
    await h.files.ready;await h.files.createFromPreset({...fm(),feedback:2},'Crash FM');fmPath=h.files.activeTonePath;
    await h.files.createFromPreset(createPsgPreset({attenuation:8}),'Crash PSG');psgPath=h.files.activeTonePath;
    h.patches.psg.settings.attenuation=12;h.project.setAutoApply(false);h.files.markDirty();
    assert.equal(store.saved.editorContexts.psg.preset.settings.attenuation,8,'the debounced IndexedDB draft is still the earlier sound');
    assert(store.journal.has('tetorica-fm2612-synth-pending-tone'),'the latest single-file PSG edit has a synchronous journal');
  } finally {h.cleanup();}
  h=harness(store);
  try {
    await h.files.ready;assert.equal(h.kind,'psg');assert.equal(h.files.activeTonePath,psgPath);assert.equal(h.patches.psg.settings.attenuation,12);
    assert(h.messages.some(message=>message.includes('Recovered')));
    await h.files.switchEditor('fm');assert.equal(h.files.activeTonePath,fmPath);assert.equal(h.patches.fm.feedback,2);
  } finally {h.cleanup();}
});

test('awaiting a file or built-in selection makes its editor context durable before an immediate reload',async()=>{
  const store={saved:null,journal:new Map()};let h=harness(store),first,second;
  try {
    await h.files.ready;
    await h.files.createFromPreset(createPsgPreset({attenuation:8}),'First PSG');first=h.files.activeTonePath;
    await h.files.createFromPreset(createPsgPreset({attenuation:3}),'Second PSG');second=h.files.activeTonePath;
    assert.equal(store.saved.activeTonePath,second);
    assert.equal(await h.files.selectFile(first),true);
    assert.equal(store.saved.activeTonePath,first,'the completed file selection has already reached IndexedDB');
    assert.equal(store.saved.editorContexts.psg.activeTonePath,first);
  } finally {h.cleanup();}
  h=harness(store);
  try {
    await h.files.ready;assert.equal(h.kind,'psg');assert.equal(h.files.activeTonePath,first);assert.equal(h.patches.psg.settings.attenuation,8);
    assert.equal(await h.files.selectPreset('psg-default'),true);
    assert.equal(store.saved.activeTonePath,null);assert.equal(store.saved.editorContexts.psg.presetId,'psg-default');
  } finally {h.cleanup();}
  h=harness(store);
  try {await h.files.ready;assert.equal(h.kind,'psg');assert.equal(h.files.activeTonePath,null);assert.equal(h.ids.psg,'psg-default');}
  finally {h.cleanup();}
});

test('software envelope edits retain Sync/Revert and immediate recovery independently from FM',async()=>{
  const store={saved:null,journal:new Map()},savedEnvelope={enabled:true,attackMs:80,decayMs:270,sustain:40,releaseMs:900};
  let h=harness(store),fmPath,psgPath;
  try {
    await h.files.ready;await h.files.createFromPreset({...fm(),feedback:3},'Envelope FM');fmPath=h.files.activeTonePath;
    await h.files.createFromPreset(createPsgPreset({envelope:savedEnvelope}),'Envelope PSG');psgPath=h.files.activeTonePath;
    await h.action('sync');h.patches.psg.settings.envelope.releaseMs=1500;h.project.setAutoApply(false);h.files.markDirty();
    assert.deepEqual(h.project.readTone(psgPath).preset.settings.envelope,{...savedEnvelope,releaseMs:1500});
    await h.files.switchEditor('fm');assert.equal(h.patches.fm.feedback,3);await h.files.switchEditor('psg');
    assert.equal(h.patches.psg.settings.envelope.releaseMs,1500);await h.action('revert');
    assert.deepEqual(h.patches.psg.settings.envelope,savedEnvelope);
    h.patches.psg.settings.envelope.sustain=12;h.project.setAutoApply(false);h.files.markDirty();
  } finally {h.cleanup();}
  h=harness(store);
  try {
    await h.files.ready;assert.equal(h.files.activeTonePath,psgPath);
    assert.deepEqual(h.patches.psg.settings.envelope,{...savedEnvelope,sustain:12});
    await h.action('revert');assert.deepEqual(h.patches.psg.settings.envelope,savedEnvelope);
    await h.files.switchEditor('fm');assert.equal(h.files.activeTonePath,fmPath);assert.equal(h.patches.fm.feedback,3);
  } finally {h.cleanup();}
});

test('a legacy saved PSG editor context migrates to Envelope Off without rewriting its original file',async()=>{
  const store={saved:null,journal:new Map()},legacy={version:1,kind:'tetorica-sega-psg',settings:{source:'tone',attenuation:7,noiseType:'white',noiseRate:'medium'}};
  let h=harness(store),psgPath;
  try {
    await h.files.ready;await h.files.createFromPreset(fm(),'Legacy context FM');
    await h.files.createFromPreset(createPsgPreset(legacy.settings),'Legacy context PSG');psgPath=h.files.activeTonePath;
    await h.files.switchEditor('fm');
    const saved=store.saved;saved.project={...saved.project,version:1};delete saved.project.workspace;delete saved.project.pendingMoves;
    for(const file of saved.project.files)if(file.path===psgPath||file.path==='/.tet.ss'+psgPath)file.data=JSON.stringify(legacy)+'\n';
    saved.editorContexts.psg.preset=structuredClone(legacy);saved.editorContexts.psg.basePreset=structuredClone(legacy);
  } finally {h.cleanup();}
  h=harness(store);
  try {
    await h.files.ready;h.patches.psg.settings.envelope.enabled=true;
    assert.equal(await h.files.switchEditor('psg'),true);assert.equal(h.files.activeTonePath,psgPath);
    assert.equal(h.patches.psg.version,2);assert.equal(h.patches.psg.settings.envelope.enabled,false);
    assert.equal(JSON.parse(h.project.fs.get(psgPath).data).version,1,'restoring an old context does not auto-save a migration');
  } finally {h.cleanup();}
});

test('FM, PSG and PCM file contexts retain independent sounds, paths and inactive compound renames',async()=>{
  const store={saved:null,journal:new Map()};let h=harness(store),fmPath,psgPath,pcmPath;
  try {
    await h.files.ready;await h.files.createFromPreset({...fm(),feedback:5},'Three FM');fmPath=h.files.activeTonePath;
    await h.files.createFromPreset(createPsgPreset({source:'noise',attenuation:9}),'Three PSG');psgPath=h.files.activeTonePath;
    await h.files.switchEditor('pcm');assert.equal(h.kind,'pcm');assert.equal(h.ids.pcm,'pcm-sine');
    h.patches.pcm.settings.volume=91;h.project.setAutoApply(false);h.files.markDirty();pcmPath=h.files.activeTonePath;
    assert.match(pcmPath,/\.pcm\.json$/);await h.action('sync');
    h.patches.pcm.settings.panRight=3;h.project.setAutoApply(false);h.files.markDirty();
    await h.files.switchEditor('fm');assert.equal(h.files.activeTonePath,fmPath);assert.equal(h.patches.fm.feedback,5);
    await h.rename(pcmPath,'Sample Bank.pcm.json');pcmPath='/presets/Sample Bank.pcm.json';
    await h.files.switchEditor('pcm');assert.equal(h.files.activeTonePath,pcmPath);assert.equal(h.ids.pcm,'vfs:'+pcmPath);
    assert.equal(h.patches.pcm.settings.panRight,3);await h.action('revert');pcmPath='/presets/pcm-sine.pcm.json';assert.equal(h.files.activeTonePath,pcmPath);assert.equal(h.patches.pcm.settings.panRight,15);
    await h.files.switchEditor('psg');assert.equal(h.files.activeTonePath,psgPath);assert.equal(h.patches.psg.settings.attenuation,9);
  } finally {h.cleanup();}
  h=harness(store);
  try {
    await h.files.ready;assert.equal(h.kind,'psg');assert.equal(h.files.activeTonePath,psgPath);
    await h.files.switchEditor('pcm');assert.equal(h.files.activeTonePath,pcmPath);assert.equal(h.patches.pcm.settings.volume,91);
    assert.equal(h.patches.pcm.settings.panRight,15);await h.files.switchEditor('fm');assert.equal(h.files.activeTonePath,fmPath);
    assert.equal(h.patches.fm.feedback,5);
  } finally {h.cleanup();}
});

test('a full PCM sample and checkpoint recover the last edit without overwriting FM/PSG contexts',async()=>{
  const originalVolume=createPcmBuiltinPreset('sine').settings.volume;
  const store={saved:null,journal:new Map()};let h=harness(store),pcmPath,fmPath,psgPath;
  try {
    await h.files.ready;await h.files.createFromPreset({...fm(),feedback:6},'Recovery FM');fmPath=h.files.activeTonePath;
    await h.files.createFromPreset(createPsgPreset({attenuation:8}),'Recovery PSG');psgPath=h.files.activeTonePath;
    const full=createPcmBuiltinPreset('sine');full.sample.data=Buffer.alloc(PCM_MAX_FRAMES,128).toString('base64');full.settings.loopEnd=PCM_MAX_FRAMES;
    await h.files.createFromPreset(normalizePcmPreset(full),'Recovery PCM');pcmPath=h.files.activeTonePath;await h.action('sync');
    h.patches.pcm.settings.volume=115;h.project.setAutoApply(false);h.files.markDirty();
    const journal=store.journal.get('tetorica-fm2612-synth-pending-tone');assert(Buffer.byteLength(journal)>128*1024);
    assert(Buffer.byteLength(journal)<384*1024);assert.equal(h.project.readTone(pcmPath).preset.settings.volume,115);
    assert.equal(store.saved.editorContexts.pcm.preset.settings.volume,originalVolume,'the saved context still predates the immediate journal');
  } finally {h.cleanup();}
  h=harness(store);
  try {
    await h.files.ready;assert.equal(h.kind,'pcm');assert.equal(h.files.activeTonePath,pcmPath);
    assert.equal(h.patches.pcm.settings.volume,115);assert.equal(h.patches.pcm.settings.loopEnd,PCM_MAX_FRAMES);
    await h.action('revert');assert.equal(h.patches.pcm.settings.volume,originalVolume);
    await h.files.switchEditor('fm');assert.equal(h.files.activeTonePath,fmPath);assert.equal(h.patches.fm.feedback,6);
    await h.files.switchEditor('psg');assert.equal(h.files.activeTonePath,psgPath);assert.equal(h.patches.psg.settings.attenuation,8);
    await h.files.selectPreset('pcm-sine');assert.equal(h.kind,'pcm');assert.equal(h.files.activeTonePath,null);
    assert.equal(store.saved.editorContexts.pcm.presetId,'pcm-sine');
  } finally {h.cleanup();}
});

test('a closing or invalidated draft connection reopens without restoring old Files or applying its old sound',async()=>{
  for(const mode of ['silent-closing','close-event','versionchange']) {
    const h=directEditHarness();
    try {
      await h.files.ready;await h.files.createFromPreset({...fm(),feedback:2},'Keep my current edit');await h.action('sync');
      const path=h.files.activeTonePath,checkpoint=h.project.savedFs.get(path).data.slice();
      h.project.fs.writeBinary('/samples/keep.bin',new Uint8Array([0,255,128,17]));
      h.project.fs.writeText('/index.js','context.latest = 37;\n');
      const code=attachCode(h);await h.files.selectFile('/index.js');
      h.patches.fm.feedback=6;h.project.setAutoApply(false);h.files.markDirty();
      const before=h.project.snapshot(),workspace=h.files.workspaceId,applied=h.applied.length,reads=h.database.readCount;
      assert(h.store.journal.has('tetorica-fm2612-synth-pending-tone'));
      if(mode==='silent-closing')h.database.closeSilently();
      else if(mode==='close-event'){h.database.forceClose();await tick();}
      else h.database.versionChange();
      assert.equal(await h.files.persistCode(),true,mode);
      assert.equal(h.database.openCount,2,mode+' opens a fresh connection exactly once');
      assert.equal(h.database.readCount,reads,'reconnect must not read and replay the persisted project');
      assert.equal(h.applied.length,applied,'reconnect must not reapply a previous preset');
      assert.equal(h.files.workspaceId,workspace);assert.equal(h.files.activeTonePath,path);
      assert.equal(h.patches.fm.feedback,6);assert.deepEqual(h.project.snapshot(),before);
      assert.deepEqual(h.store.saved.project,before);assert.equal(h.store.saved.editorContexts.fm.preset.feedback,6);
      assert.deepEqual(h.store.saved.codeState,{mode:'code',path:'/index.js'});
      assert.equal(code.controls.activePath,'/index.js');assert.equal(code.controls.isCodeMode(),true);
      assert.deepEqual(h.project.savedFs.get(path).data,checkpoint);
      assert.equal(h.store.journal.has('tetorica-fm2612-synth-pending-tone'),false,'the committed latest edit can retire its recovery journal');
      assert(!h.messages.some(message=>/Could not save|File operation failed|Local draft unavailable/.test(message)));
    } finally {h.cleanup();}
  }
});

test('a forced connection close retries an older transaction before a newer draft and keeps its recovery journal until the latest commit',async()=>{
  const h=harness();let older,newer;
  try {
    await h.files.ready;await h.files.createFromPreset({...fm(),feedback:1},'Pending writes');await h.action('sync');
    const path=h.files.activeTonePath,checkpoint=h.project.savedFs.get(path).data.slice();
    h.project.fs.writeText('/index.js','context.version = 1;\n');
    h.database.holdWrites=1;
    older=h.files.persistCode();older.catch(()=>{});await until(()=>h.database.pending.length===1);
    const oldConnection=h.database.connections.at(-1),oldSnapshot=structuredClone(h.database.pending[0].value),applied=h.applied.length;
    h.project.fs.writeText('/index.js','context.version = 2;\n');
    h.project.fs.writeBinary('/samples/latest.bin',new Uint8Array([4,0,255,128]));
    h.patches.fm.feedback=7;h.project.setAutoApply(false);h.files.markDirty();
    const journal=h.store.journal.get('tetorica-fm2612-synth-pending-tone');assert(journal);
    const current=h.project.snapshot();newer=h.files.persistCode();newer.catch(()=>{});
    h.database.holdWrites=2;h.database.forceClose(oldConnection);
    await until(()=>h.database.pending.length===1&&h.database.pending[0].db!==oldConnection);
    assert.equal(h.store.journal.get('tetorica-fm2612-synth-pending-tone'),journal,'aborting the older write retains the newer recovery journal');
    assert.deepEqual(h.database.pending[0].value,oldSnapshot,'the retry writes the snapshot owned by its original caller');
    h.database.releaseWrite();assert.equal(await older,true);
    await until(()=>h.database.pending.length===1);
    assert.equal(h.store.saved.editorContexts.fm.preset.feedback,1,'the older commit cannot silently contain a later mutable edit');
    assert.equal(h.store.journal.get('tetorica-fm2612-synth-pending-tone'),journal,'an older completed save must not clear a newer tone journal');
    assert.deepEqual(h.project.snapshot(),current,'reopening and retrying never restore old files over the current project');
    assert.equal(h.applied.length,applied);assert.equal(h.patches.fm.feedback,7);
    h.database.releaseWrite();assert.equal(await newer,true);
    assert.deepEqual(h.store.saved.project,current);assert.equal(h.store.saved.editorContexts.fm.preset.feedback,7);
    assert.equal(h.store.journal.has('tetorica-fm2612-synth-pending-tone'),false);
    assert.deepEqual(h.project.savedFs.get(path).data,checkpoint);
    assert.equal(h.database.openCount,2);assert.equal(h.database.readCount,1,'only startup reads the saved project');
  } finally {
    h.database.holdWrites=0;while(h.database.pending.length)h.database.releaseWrite();
    await Promise.allSettled([older,newer].filter(Boolean));h.cleanup();
  }
});

test('repeated connection failure leaves the in-memory project and last tone recovery available for a later save',async()=>{
  const h=harness();
  try {
    await h.files.ready;await h.files.createFromPreset({...fm(),feedback:1},'Unsaved sound');
    h.patches.fm.feedback=5;h.project.setAutoApply(false);h.files.markDirty();h.project.fs.writeText('/index.js','// keep unsaved source\n');
    const journal=h.store.journal.get('tetorica-fm2612-synth-pending-tone'),before=h.project.snapshot(),saved=structuredClone(h.store.saved);
    h.database.failStarts=2;
    await assert.rejects(h.files.persistCode(),error=>error.name==='InvalidStateError');
    assert.deepEqual(h.project.snapshot(),before);assert.deepEqual(h.store.saved,saved);
    assert.equal(h.store.journal.get('tetorica-fm2612-synth-pending-tone'),journal);
    assert.equal(h.patches.fm.feedback,5);
    assert.equal(await h.files.persistCode(),true,'a future explicit save can recover without a page reload');
    assert.deepEqual(h.store.saved.project,before);assert.equal(h.store.journal.has('tetorica-fm2612-synth-pending-tone'),false);
  } finally {h.cleanup();}
});

test('an unreadable startup draft is never replaced by default project data or later automatic saves',async()=>{
  const store={saved:null,journal:new Map()};let h=harness(store);
  try {
    await h.files.ready;await h.files.createFromPreset({...fm(),feedback:6},'Unread protected sound');
    h.project.fs.writeBinary('/samples/protected.bin',new Uint8Array([0,255,42,128]));
    h.project.fs.writeText('/index.js','// keep this persisted source\n');await h.files.persistCode();
  }finally{h.cleanup();}
  const saved=structuredClone(store.saved);h=harness(store);h.database.failReads=1;
  try {
    await h.files.ready;
    assert(h.messages.some(message=>message.includes('Local draft unavailable')));
    assert.deepEqual(store.saved,saved,'startup failure must not write the empty default project over unread data');
    assert.equal(h.database.writeCount,0);assert.equal(h.database.openCount,1,'unknown storage failures are not retried as closing connections');
    h.project.fs.writeText('/new-work.js','// still editable and exportable\n');h.patches.fm.feedback=3;h.project.setAutoApply(false);h.files.markDirty();
    assert.equal(await h.files.persistCode(),false,'unsafe autosave remains disabled for this session');
    assert.equal(h.project.fs.get('/new-work.js').data,'// still editable and exportable\n');
    assert.deepEqual(store.saved,saved);assert.equal(h.database.writeCount,0);
  }finally{h.cleanup();}
});

test('manual Files edits keep saved sounds through selection and reload; selected-tone Save during Code leaves unrelated drafts pending',async()=>{
  const store={saved:null,journal:new Map()},applied=[];let h=directEditHarness(store,{onApplySaved:info=>applied.push(info)}),fmPath,psgPath;
  try {
    await h.files.ready;h.byId('synthFmCaptureFormat').value='vgi';
    await h.files.createFromPreset({...fm(),feedback:1},'Manual FM');fmPath=h.files.activeTonePath;
    await h.files.createFromPreset(createPsgPreset({attenuation:6}),'Manual PSG');psgPath=h.files.activeTonePath;
    h.project.fs.writeText('/index.js','// saved Code');const code=attachCode(h);await h.files.selectFile('/index.js');
    await h.files.setAutoApply(false);await h.files.selectFile(fmPath);const before=applied.length;
    h.patches.fm.feedback=7;h.files.markDirty();assert.equal(applied.length,before,'working edits never publish a saved sound');
    assert.equal(h.project.readTone(fmPath).preset.feedback,7);assert.equal(h.files.getSavedEditorPreset('fm').feedback,1);
    let row=h.byId('synthFilesTree').querySelectorAll('button[data-file-path]').find(node=>node.dataset.filePath===fmPath);
    assert.equal(row.dataset.unsaved,'true');assert(row.querySelector('.synth-file-unsaved'));assert.equal(h.byId('synthFileDirty').textContent,'');
    await h.files.selectFile(psgPath);h.patches.psg.settings.attenuation=3;h.files.markDirty();
    await h.files.selectFile(fmPath);assert.equal(h.patches.fm.feedback,7);assert.equal(h.files.getSavedEditorPreset('fm').feedback,1);
    await h.action('save');assert.equal(code.controls.isCodeMode(),true);assert.equal(code.controls.activePath,'/index.js');
    assert.equal(h.project.readTone(fmPath,{version:'saved'}).preset.feedback,7);assert.equal(h.project.readTone(psgPath,{version:'saved'}).preset.settings.attenuation,6);
    assert(h.project.isToneModified(psgPath));assert.equal(h.project.isToneModified(fmPath),false);
    assert.deepEqual(applied.at(-1).paths,[fmPath,fmPath+'.synth.json']);assert.equal(applied.at(-1).all,false);
    row=h.byId('synthFilesTree').querySelectorAll('button[data-file-path]').find(node=>node.dataset.filePath===fmPath);assert.equal(row.querySelector('.synth-file-unsaved'),null);
  }finally{h.cleanup();}
  h=directEditHarness(store,{onApplySaved:info=>applied.push(info)});
  try {
    await h.files.ready;assert.equal(h.files.isAutoApply(),false);assert.equal(h.project.readTone(psgPath).preset.settings.attenuation,3);
    assert.equal(h.files.getSavedEditorPreset('psg').settings.attenuation,6);
    await h.action('saveAll');assert.equal(applied.at(-1).all,true);assert.equal(h.project.readTone(psgPath,{version:'saved'}).preset.settings.attenuation,3);assert.deepEqual(h.project.getDirtyPaths(),[]);
  }finally{h.cleanup();}
});

test('Auto apply starts on, manual built-in edits retain the initialized saved preset, and enabling applies pending files once',async()=>{
  const applied=[],modes=[],h=directEditHarness(undefined,{onApplySaved:info=>applied.push(info),onAutoApplyChanged:value=>modes.push(value)});
  try {
    await h.files.ready;assert.equal(h.files.isAutoApply(),true);assert.equal(h.byId('synthAutoApplyToggle').checked,true);
    h.patches.fm.feedback=2;h.files.markDirty();assert.equal(h.project.readTone(h.files.activeTonePath,{version:'saved'}).preset.feedback,2);assert.equal(h.project.isToneModified(h.files.activeTonePath),false);
    await h.files.selectPreset('one-op-basic');await h.files.setAutoApply(false);h.patches.fm.feedback=6;h.files.markDirty();
    assert.equal(h.files.getSavedEditorPreset('fm').feedback,0,'first edit of an unsaved built-in never advances its playback baseline');
    assert.equal(h.byId('synthFileSaveAllButton').disabled,false);await h.files.setAutoApply(true);
    assert.equal(h.files.getSavedEditorPreset('fm').feedback,6);assert.equal(h.project.isToneModified(h.files.activeTonePath),false);
    assert.deepEqual(modes,[false,true]);assert.equal(applied.at(-1).auto,true);assert.equal(applied.at(-1).modeSwitch,true);assert.equal(applied.at(-1).all,true);
    assert.equal(h.byId('synthAutoApplyToggle').checked,true);assert.equal(h.byId('synthFileSaveAllButton').disabled,true);
  }finally{h.cleanup();}
});

test('Discard after a manual rename restores the original path and saved author sound without publishing another sound',async()=>{
  const applied=[],h=directEditHarness(undefined,{onApplySaved:info=>applied.push(info)});
  try {
    await h.files.ready;await h.files.createFromPreset({...fm(),feedback:2},'Original');const original=h.files.activeTonePath;
    await h.files.setAutoApply(false);h.patches.fm.feedback=6;h.files.markDirty();await h.rename(original,'Renamed.fm.json');
    const renamed=h.files.activeTonePath;assert.equal(h.files.getSavedEditorPreset('fm').feedback,2);const count=applied.length;
    await h.action('discard');assert.equal(h.files.activeTonePath,original);assert.equal(h.project.fs.has(renamed),false);assert.equal(h.patches.fm.feedback,2);
    assert.equal(applied.length,count);assert.equal(h.files.getSavedEditorPreset('fm').feedback,2);assert.deepEqual(h.project.getDirtyPaths(),[]);
    await h.action('undo');assert.equal(h.files.activeTonePath,renamed);assert.equal(h.patches.fm.feedback,6);assert.equal(h.files.getSavedEditorPreset('fm').feedback,2);
    assert.equal(applied.at(-1).initial,true);
  }finally{h.cleanup();}
});
