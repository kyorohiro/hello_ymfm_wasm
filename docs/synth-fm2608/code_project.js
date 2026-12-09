import {SSG_CHANNEL_FORMAT,applySsgChannel} from '../synth/opn_ssg_capture.js';
import {FM2608_TIMED_EXAMPLE,FM2608_RHYTHM_EXAMPLE,FM2608_ADPCM_EXAMPLE} from './code_examples.js';
// OPNA Code project data. Restoring Files never creates audio or runs Code.
import {createVirtualFileSystem,isCheckpointPath} from '../js/tetorica_virtual_files/filesystem.js';
import {normalizeVirtualPath} from '../js/tetorica_virtual_files/path.js';
import {createPlaygroundCassetteZip,loadPlaygroundCassette} from '../playground/playground_cassette.js';
import {createSynthCodeProject} from '../synth/synth_code_project.js?code-files-scope=2';
import {createSynthProjectStore} from '../synth/synth_project_store.js?v=draft-reconnect-1';
import {readPreset,readFmPreset,createDefaultPreset} from './preset.js';

export const FM2608_RHYTHM_VOICE_FORMAT='tetorica-fm2608-rhythm-voice';
export const FM2608_SSG_FORMAT='tetorica-fm2608-ssg';
export const FM2608_VOICE_FORMAT='tetorica-fm2608-fm';
export const FM2608_PROJECT_FORMAT='tetorica-fm2608-code-project';
export const FM2608_PROJECT_MANIFEST='/fm2608-synth.project.json';
export const FM2608_PROJECT_STORAGE_KEY='tetorica-fm2608-synth-project-v1';
// Reserve 4 MiB for the OPNA preset with a complete 2 MiB ADPCM-B memory image.
export const FM2608_PROJECT_FILE_BYTES=12*1024*1024;
export const FM2608_PROJECT_CODE_LENGTH=2*1024*1024;
const MAX_TEXT=FM2608_PROJECT_CODE_LENGTH;
const clone=value=>structuredClone(value);
export const isFm2608CodePath=path=>typeof path==='string'&&/\.m?js$/i.test(path)&&!path.split('/').some(part=>['.git','.tet.ss'].includes(part));
export const isFm2608TextPath=path=>/\.(?:m?js|json|txt|md|css|html|csv|ya?ml|glsl)$/i.test(path);
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const text=data=>typeof data==='string'?data:decoder.decode(data);
const name=value=>{if(typeof value!=='string'||!value.trim()||value.length>120||/[\u0000-\u001f/\\]/.test(value))throw Error('Project name must be 1–120 characters without slashes.');return value.trim();};
const editorPath=(path,fs)=>typeof path==='string'&&path.startsWith('/')&&!path.split('/').some(part=>['..','.git','.tet.ss'].includes(part))&&fs.get(path)?.type==='text';
function codeState(value,fs){
  if(value==null)return{mode:'keyboard',path:null};
  if(!value||!['keyboard','code'].includes(value.mode)||value.path!==null&&!editorPath(value.path,fs))throw Error('Invalid OPNA Code selection.');
  return{mode:value.mode,path:value.path};
}
function selectedPath(value,fs){if(value===null||value===undefined)return null;const path=normalizeVirtualPath(value);if(!fs.stat(path))throw Error('Selected project file is missing.');return path;}
function pathForUser(path){path=normalizeVirtualPath(path);if(path==='/'||path===FM2608_PROJECT_MANIFEST||isCheckpointPath(path))throw Error('That project path is reserved.');return path;}
/** Validate a portable sound without rewriting the editable source document.
 * Only explicit sound selection applies this data to the current OPNA. */
export function readFm2608ProjectSound(data){
  const value=typeof data==='string'||ArrayBuffer.isView(data)||data instanceof ArrayBuffer?JSON.parse(text(data)):data;
  if(value?.format===FM2608_RHYTHM_VOICE_FORMAT){
    const {channel,section}=value.importedVoice??{};
    const preset=createDefaultPreset();
    if(value.version!==1||section!=='rhythm'||!Number.isInteger(channel)||channel<0||channel>=preset.rhythm.voices.length)
      throw Error('Invalid rhythm voice preset.');
    preset.rhythm.voices[channel]=value.voice;
    return readPreset({...preset,name:value.name});
  }
  if(value?.format===SSG_CHANNEL_FORMAT){
    const preset=createDefaultPreset();
    return readPreset({...preset,name:'SSG CH'+(value.channel+1),ssg:applySsgChannel(preset.ssg,value,'volume')});
  }
  if(value?.format===FM2608_SSG_FORMAT){
    if(value.version!==1)throw Error('Unsupported SSG preset version.');
    return readPreset({...createDefaultPreset(),name:value.name,ssg:value.ssg});
  }
  if(value?.format===FM2608_VOICE_FORMAT){
    const channel=value.importedVoice?.channel;
    if(value.version!==1||value.importedVoice?.section!=='fm'||(channel!=='auto'&&(!Number.isInteger(channel)||channel<0||channel>=6)))throw Error('Invalid FM voice preset.');
    const preset=createDefaultPreset();
    return readPreset({...preset,name:value.name,fm:Array(6).fill(value.voice),lfo:value.lfo,channel3:value.channel3??preset.channel3});
  }
  if(value?.format!=='tetorica-fm2608-synth')return null;
  return readPreset(value);
}
export function readFm2608BankVoices(text, path) {
  let value;
  try { value = JSON.parse(text); }
  catch (error) {
    if (/\.(?:opna|fm)\.json$/i.test(path)) throw error;
    return [];
  }
  if (value?.format === FM2608_VOICE_FORMAT) return [readFm2608ProjectSound(value).fm[0]];
  if (value?.format !== 'tetorica-fm2608-synth' || (value.importedVoice && value.importedVoice.section !== 'fm')) return [];
  if (value.version !== 1 || !Array.isArray(value.fm) || value.fm.length !== 6) throw Error('Invalid OPNA FM channels.');
  const channel = value.importedVoice?.channel;
  if (value.importedVoice && channel !== 'auto') {
    if (!Number.isInteger(channel) || channel < 0 || channel >= 6) throw Error('Invalid imported FM channel.');
    return [readFmPreset(value.fm[channel])];
  }
  const fm = value.fm.map(readFmPreset);
  if (channel === 'auto') {
    const first = JSON.stringify(fm[0]);
    if (fm.every(voice => JSON.stringify(voice) === first)) return [fm[0]];
  }
  return fm;
}
function validateFiles(fs){
  let total=0;
  for(const file of fs.list()){
    total+=file.type==='text'?new TextEncoder().encode(file.data).byteLength:file.data.byteLength;
    if(isCheckpointPath(file.path))continue;
    if(file.path===FM2608_PROJECT_MANIFEST)throw Error('OPNA project manifest is reserved.');
    if(isFm2608CodePath(file.path)&&(file.type!=='text'||file.data.length>MAX_TEXT))throw Error('JavaScript files must be UTF-8 text no larger than 2 MiB.');
  }
  if(total>FM2608_PROJECT_FILE_BYTES)throw Error('Code project files exceed the 12 MiB cassette limit. Export or split the project to keep all files.');
}
export function createFm2608CodeProject({settings=createDefaultPreset(),snapshot,starterCode,getStarterCode}={}){
  const fs=createVirtualFileSystem(),listeners=new Set();
  let current=readPreset(settings),selected=null,state={mode:'keyboard',path:null},projectName='Tetorica FM2608 Synth',restoring=false,entryCache=null;
  const notify=()=>{if(!restoring)for(const listener of listeners)listener();};
  fs.onDidChange(()=>{entryCache=null;notify();});
  const project={fs,onDidChange(listener){listeners.add(listener);return()=>listeners.delete(listener);},
    get settings(){return readPreset(current);},setSettings(value){const next=readPreset(value);if(JSON.stringify(next)!==JSON.stringify(current)){current=next;notify();}return project.settings;},
    listEntries(){
      entryCache??=fs.list().map(file=>({path:file.path,revision:file.revision,type:'file',fileType:file.type,size:file.type==='text'?new TextEncoder().encode(file.data).byteLength:file.data.byteLength}));
      return entryCache.map(entry=>({...entry}));
    },
    get selectedPath(){return selected;},get cassetteName(){return projectName;},
    select(path){const next=selectedPath(path,fs);if(next!==selected){selected=next;notify();}return selected;},
    writeEditorText(path,source){
      path=pathForUser(path);if(typeof source!=='string')throw TypeError('Editor content must be text.');
      if(!editorPath(path,fs)&&!(isFm2608CodePath(path)&&!fs.has(path)))throw Error('Choose a project text file.');
      if(isFm2608CodePath(path)&&source.length>MAX_TEXT)throw Error('JavaScript files must be UTF-8 text no larger than 2 MiB.');
      const encoder=new TextEncoder();let total=encoder.encode(source).byteLength;
      for(const file of fs.list())if(file.path!==path)total+=file.type==='text'?encoder.encode(file.data).byteLength:file.data.byteLength;
      if(total>FM2608_PROJECT_FILE_BYTES)throw Error('Code project files exceed the 12 MiB cassette limit. Export or split the project to keep all files.');
      fs.writeText(path,source);
    },
    setCodeState(value){const next=codeState(value,fs);if(next.mode!==state.mode||next.path!==state.path){state=next;notify();}},getCodeState:()=>clone(state),
    prepareNew(){
      // Prepare defaults separately, using the original starter rather than edited Code.
      const fresh=createFm2608CodeProject({starterCode:getStarterCode?getStarterCode():starterCode??''});
      fresh.select('/index.js');fresh.setCodeState({mode:'keyboard',path:'/index.js'});
      return fresh.snapshot();
    },
    snapshot(){return{format:FM2608_PROJECT_FORMAT,version:1,name:projectName,settings:project.settings,selectedPath:selected,codeState:clone(state),filesystem:fs.snapshot()};},
    restore(value){
      if(value?.format!==FM2608_PROJECT_FORMAT||value.version!==1)throw Error('Unsupported OPNA project format/version.');
      const candidate=createVirtualFileSystem();candidate.restore(value.filesystem);validateFiles(candidate);
      const nextSettings=readPreset(value.settings),nextSelected=selectedPath(value.selectedPath,candidate),nextState=codeState(value.codeState,candidate),nextName=name(value.name);
      restoring=true;try{fs.restore(candidate.snapshot());current=nextSettings;selected=nextSelected;state=nextState;projectName=nextName;}finally{restoring=false;}notify();return project.snapshot();
    },
    importFiles(entries){
      const candidate=createVirtualFileSystem();candidate.restore(fs.snapshot());
      const normalized=entries.map(entry=>({path:pathForUser(entry.path),type:entry.type??(isFm2608TextPath(entry.path)?'text':'binary'),data:entry.data}));
      for(const entry of normalized)if(entry.type==='text'&&typeof entry.data!=='string')entry.data=text(entry.data);
      candidate.writeFiles(normalized);validateFiles(candidate);fs.restore(candidate.snapshot());return normalized.map(entry=>entry.path);
    },
    async prepareImport(bytes){
      const cassette=await loadPlaygroundCassette(bytes),files=[],manifest=cassette.files.get(FM2608_PROJECT_MANIFEST.slice(1));
      let metadata=null;if(manifest){try{metadata=JSON.parse(text(manifest));}catch{throw Error('Invalid OPNA project manifest JSON.');}}
      for(const [path,data]of cassette.files){if('/'+path===FM2608_PROJECT_MANIFEST)continue;files.push({path:'/'+path,type:isFm2608TextPath(path)?'text':'binary',data:isFm2608TextPath(path)?text(data):data});}
      const candidate=createFm2608CodeProject({settings:current});candidate.fs.writeFiles(files);
      for(const directory of cassette.directories)if(directory!=='/')candidate.fs.mkdir(directory,{recursive:true});
      const next=metadata??{format:FM2608_PROJECT_FORMAT,version:1,name:projectName,settings:project.settings,selectedPath:null,codeState:{mode:'keyboard',path:null}};
      candidate.restore({...next,filesystem:candidate.fs.snapshot()});return candidate.snapshot();
    },
    exportProject(){
      validateFiles(fs);const {filesystem,...manifest}=project.snapshot();
      return createPlaygroundCassetteZip([...fs.list(),{path:FM2608_PROJECT_MANIFEST,type:'text',data:JSON.stringify(manifest,null,2)+'\n'}],{directories:fs.listDirectories(),preserveMetadataFiles:true});
    },
  };
  Object.assign(project,createSynthCodeProject(project));
  if(starterCode===undefined&&!snapshot&&getStarterCode)starterCode=getStarterCode();
  if(starterCode!==undefined){if(typeof starterCode!=='string')throw TypeError('Starter code must be text.');fs.writeText('/index.js',starterCode);}
  if(!snapshot){fs.writeText('/examples/timed-fm-ssg.js',FM2608_TIMED_EXAMPLE);fs.writeText('/examples/timed-rhythm.js',FM2608_RHYTHM_EXAMPLE);fs.writeText('/examples/timed-adpcm.js',FM2608_ADPCM_EXAMPLE);}
  if(snapshot)project.restore(snapshot);
  return project;
}

function storageJson(snapshot){return JSON.stringify(snapshot,(_key,value)=>value instanceof Uint8Array?{$opnaBytes:Array.from(value)}:value);}
function storageParse(source){return JSON.parse(source,(_key,value)=>value&&Array.isArray(value.$opnaBytes)?Uint8Array.from(value.$opnaBytes):value);}
export function createFm2608ProjectStore({indexedDB=globalThis.indexedDB,storage=globalThis.localStorage}={}){
  return createSynthProjectStore({indexedDB,name:'tetorica-fm2608-synth-files',
    readFallback(){const source=storage?.getItem(FM2608_PROJECT_STORAGE_KEY);return source?storageParse(source):null;},
    writeFallback(snapshot){if(!storage)return false;storage.setItem(FM2608_PROJECT_STORAGE_KEY,storageJson(snapshot));return true;},
  });
}
