import {createSynthProject,isSynthTonePath,isFmJsonPath,isPsgPresetPath,isPcmPresetPath,synthStatePath} from './synth_project.js?v=fm-channel-presets-1';
import {CHECKPOINT_ROOT} from '../js/tetorica_virtual_files/filesystem.js';
import {resolvePath} from '../js/tetorica_virtual_files/path.js';

const KIND='tetorica-fm2612-synth-recovery';
const MAX_BYTES=128*1024;
const PCM_MAX_BYTES=384*1024;
const encoder=new TextEncoder();
const validWorkspace=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);

function validateIdentity(workspaceId,generation) {
  if(!validWorkspace(workspaceId))throw Error('Invalid Synth recovery workspace identity');
  if(!Number.isSafeInteger(generation)||generation<0)throw Error('Invalid Synth recovery generation');
}
function validatePath(path) {
  if(typeof path!=='string'||!path.startsWith('/')||resolvePath(path)!==path||!isSynthTonePath(path)||path==='/sys'||path.startsWith('/sys/'))throw Error('Invalid Synth recovery instrument path');
  return path;
}
const sizeError=limit=>Error(`Synth recovery exceeds the ${limit/1024} KiB limit`);
function record(file,limit,compactPcm=false) {
  if(!file)throw Error('Synth recovery requires the current instrument and its state');
  if((file.type==='binary'?file.data.byteLength:encoder.encode(file.data).byteLength)>limit)throw sizeError(limit);
  // Cassette files are binary UTF-8. A PCM sample's base64 JSON would grow
  // several times if journaled as numeric bytes; text retains the exact UTF-8
  // contents while fitting both the current sound and its checkpoint.
  if(compactPcm&&file.type==='binary')return {path:file.path,type:'text',data:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(file.data)};
  return {path:file.path,type:file.type,data:file.type==='binary'?Array.from(file.data):file.data};
}

/** Serialize only a small complete tone and its checkpoints, never the Cassette.
 * Caller owns persistence and workspace/generation ordering.
 * @param {ReturnType<typeof createSynthProject>} project
 * @param {string} path
 * @param {string} workspaceId
 * @param {number} generation
 * @returns {string} */
export function createToneRecovery(project,path,workspaceId,generation) {
  validateIdentity(workspaceId,generation);path=validatePath(path);
  const pcm=isPcmPresetPath(path),limit=pcm?PCM_MAX_BYTES:MAX_BYTES;
  const read=target=>{
    if(!project.fs.has(target))return null;
    if(project.fs.stat(target).size>limit)throw sizeError(limit);
    return record(project.fs.get(target),limit,pcm&&target!=='/.gitignore');
  };
  const state=isFmJsonPath(path)||isPsgPresetPath(path)||pcm?null:synthStatePath(path),entries=[read(path),...(state?[read(state)]:[])];
  if(entries.some(entry=>!entry))throw Error('Synth recovery requires the current instrument and its state');
  for(const extra of [CHECKPOINT_ROOT+path,...(state?[CHECKPOINT_ROOT+state]:[]),'/.gitignore']){
    const entry=read(extra);if(entry)entries.push(entry);
  }
  let savedEntries=null;
  if(project.savedFs){savedEntries=[];for(const target of [path,...(state?[state]:[])]){
    if(!project.savedFs.has(target))continue;
    if(project.savedFs.stat(target).size>limit)throw sizeError(limit);
    savedEntries.push(record(project.savedFs.get(target),limit,pcm));
  }}
  const raw=JSON.stringify({version:savedEntries?2:1,kind:KIND,workspaceId,generation,activeTonePath:path,entries,...(savedEntries?{savedEntries,autoSave:project.autoApply}: {})});
  // Use the same validation for locally produced and recovered records.
  parseToneRecovery(raw);
  return raw;
}

/** Validate recovery data without changing the live project.
 * @param {string} raw
 * @returns {{workspaceId:string,generation:number,activeTonePath:string,entries:Array<{path:string,type:'text'|'binary',data:string|Uint8Array}>}} */
export function parseToneRecovery(raw) {
  if(typeof raw!=='string'||raw.length>PCM_MAX_BYTES||encoder.encode(raw).byteLength>PCM_MAX_BYTES)throw sizeError(PCM_MAX_BYTES);
  let value;
  try{value=JSON.parse(raw);}catch{throw Error('Invalid Synth recovery JSON');}
  if(!value||![1,2].includes(value.version)||value.kind!==KIND||!Array.isArray(value.entries)||value.entries.length<1||value.entries.length>5)throw Error('Unsupported Synth recovery format');
  validateIdentity(value.workspaceId,value.generation);
  const path=validatePath(value.activeTonePath),limit=isPcmPresetPath(path)?PCM_MAX_BYTES:MAX_BYTES;
  if(raw.length>limit||encoder.encode(raw).byteLength>limit)throw sizeError(limit);
  const state=isFmJsonPath(path)||isPsgPresetPath(path)||isPcmPresetPath(path)?null:synthStatePath(path);
  const allowed=new Set([path,...(state?[state]:[]),CHECKPOINT_ROOT+path,...(state?[CHECKPOINT_ROOT+state]:[]),'/.gitignore']),seen=new Set(),entries=[];
  for(const entry of value.entries){
    if(!entry||typeof entry!=='object'||Object.keys(entry).some(key=>!['path','type','data'].includes(key))||!allowed.has(entry.path)||seen.has(entry.path))throw Error('Invalid or duplicate Synth recovery path');
    seen.add(entry.path);
    let data;
    if(entry.type==='text'&&typeof entry.data==='string')data=entry.data;
    else if(entry.type==='binary'&&Array.isArray(entry.data)&&entry.data.length<=limit&&entry.data.every(byte=>Number.isInteger(byte)&&byte>=0&&byte<=255))data=Uint8Array.from(entry.data);
    else throw Error(`Invalid Synth recovery file data: ${entry.path}`);
    entries.push({path:entry.path,type:entry.type,data});
  }
  if(!seen.has(path)||state&&!seen.has(state))throw Error('Incomplete Synth recovery instrument pair');
  const saved=CHECKPOINT_ROOT+path,savedState=state?CHECKPOINT_ROOT+state:null;
  if(state&&seen.has(saved)!==seen.has(savedState))throw Error('Incomplete Synth recovery checkpoint pair');
  const current=entries.find(entry=>entry.path===path);
  if(state&&current.type!=='binary')throw Error('Synth recovery instrument must contain binary TFI/VGI data');
  createSynthProject({snapshot:{version:1,files:entries,directories:[]}}).readTone(path);
  if(seen.has(saved)){
    const old=entries.filter(entry=>entry.path===saved||savedState&&entry.path===savedState).map(entry=>({...entry,path:entry.path.slice(CHECKPOINT_ROOT.length)}));
    if(state&&old.find(entry=>entry.path===path).type!=='binary')throw Error('Synth recovery checkpoint must contain binary TFI/VGI data');
    createSynthProject({snapshot:{version:1,files:old,directories:[]}}).readTone(path);
  }
  let savedEntries;
  if(value.version===2){
    if(typeof value.autoSave!=='boolean'||!Array.isArray(value.savedEntries)||value.savedEntries.length>(state?2:1))throw Error('Invalid Synth saved recovery state');
    const allowedSaved=new Set([path,...(state?[state]:[])]),seenSaved=new Set();savedEntries=[];
    for(const entry of value.savedEntries){
      if(!entry||!allowedSaved.has(entry.path)||seenSaved.has(entry.path))throw Error('Invalid saved Synth recovery path');
      seenSaved.add(entry.path);let data;
      if(entry.type==='text'&&typeof entry.data==='string')data=entry.data;
      else if(entry.type==='binary'&&Array.isArray(entry.data)&&entry.data.length<=limit&&entry.data.every(byte=>Number.isInteger(byte)&&byte>=0&&byte<=255))data=Uint8Array.from(entry.data);
      else throw Error('Invalid saved Synth recovery data');
      savedEntries.push({path:entry.path,type:entry.type,data});
    }
    if(savedEntries.length&&!seenSaved.has(path)||state&&seenSaved.has(state)&&!seenSaved.has(path))throw Error('Incomplete saved Synth recovery instrument');
    if(savedEntries.length)createSynthProject({snapshot:{version:1,files:savedEntries,directories:[]}}).readTone(path);
    if(value.autoSave){const working=entries.filter(entry=>allowedSaved.has(entry.path));if(working.length!==savedEntries.length||working.some(entry=>{const saved=savedEntries.find(file=>file.path===entry.path);return !saved||saved.type!==entry.type||(typeof entry.data==='string'?entry.data!==saved.data:entry.data.length!==saved.data.length||entry.data.some((byte,index)=>byte!==saved.data[index]));}))throw Error('Auto apply recovery versions differ');}
  }
  return {workspaceId:value.workspaceId,generation:value.generation,activeTonePath:path,entries,...(savedEntries?{savedEntries,autoSave:value.autoSave}:{})};
}
