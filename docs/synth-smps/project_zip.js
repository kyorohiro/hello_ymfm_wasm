// SPDX-License-Identifier: BSD-3-Clause
import {createStoredZipBytes} from '../vgm_analyzer/stored_zip.js';
import {MAX_CASSETTE_BYTES} from '../vgm_analyzer/zip_reader.js';
import {validateDocuments} from './workspace.js';
import {prepareBank} from './sfx.js';
import {parseSong,hex} from './driver.js';
import {assembleSource} from './source.js';
import {createProject,readHex} from './project.js';

export const manifestPath='smps-project.json';
const version='tetorica-smps-sonic2-1';

export function exportProject(project) {
  const {song,files,selected,samples}=project;
  const manifest={version,base:song.base,selected,
    voices:[...files.keys()].filter(path=>path.startsWith('fm/')).length,
    periods:song.psg?.periods,initialTL:song.initialTL && Array.from(song.initialTL),
    samples:samples ? [...samples.keys()] : []};
  if(project.listing) manifest.track=project.listing.label;
  const entries=[];
  let size=22;
  const encoder=new TextEncoder();
  function add(name,value) {
    const data=typeof value==='string' ? encoder.encode(value) : value;
    size+=76+2*encoder.encode(name).length+data.length;
    if(size>MAX_CASSETTE_BYTES) throw Error('Project ZIP exceeds 16 MiB.');
    entries.push({name,data});
  }
  if(project.documents?.size) {
    validateDocuments(project.documents);
    manifest.folders=[];
    for(const [path,text] of project.documents)
      if(text===null) manifest.folders.push(path);
      else add('workspace/'+path,text);
  }
  for(const effect of project.effects?.effects??[]) add('sfx/'+effect.name,effect.bytes);
  add(manifestPath,JSON.stringify(manifest,null,2));
  for(const [path,file] of files) {
    add(path,file.text);
    if(file.draft!==file.text) add('drafts/'+path,file.draft);
  }
  if(project.code!==undefined) add('index.js',project.code);
  if(project.source!==undefined) add('sequence.seq',project.source);
  if(project.listing && project.listing.text!==project.listing.draft)
    add('drafts/sequence.seq',project.listing.draft);
  for(const [id,pcm] of samples ?? []) add('samples/'+hex(id)+'.pcm',pcm);
  return createStoredZipBytes(entries);
}

const integer=(n,max)=>Number.isInteger(n) && n>=0 && n<=max;
const vector=(xs,n,max)=>Array.isArray(xs) && xs.length===n && xs.every(x=>integer(x,max));

export async function importProject(entries) {
  const pending=new Map(entries.map(entry=>[entry.path,entry]));
  if(pending.size!==entries.length) throw Error('Duplicate project entry.');
  const decoder=new TextDecoder('utf-8',{fatal:true});
  async function take(path) {
    const entry=pending.get(path);
    if(!entry) throw Error('Missing project file '+path);
    pending.delete(path);
    return entry.read();
  }
  const text=async path=>decoder.decode(await take(path));
  const meta=JSON.parse(await text(manifestPath));
  if(meta?.version!==version) throw Error('Unsupported SMPS project version.');
  const {base,voices,selected,periods,initialTL,samples}=meta;
  if(!integer(base,65535) || !integer(voices,2621) ||
     (periods!==undefined && !vector(periods,70,65535)) ||
     (initialTL!==undefined && !vector(initialTL,4,255)) ||
     !Array.isArray(samples) || samples.length>7 || new Set(samples).size!==samples.length ||
     samples.some(id=>!integer(id,0x87) || id<0x81)) throw Error('Invalid SMPS project metadata.');

  const applied=new Map();
  async function data(path) {
    const value=await text(path);
    applied.set(path,value);
    return readHex(value);
  }
  const seq=await data('sequence.hex');
  if(seq.length+25*voices>65536-base) throw Error('Project exceeds Z80 address space.');
  const bytes=new Uint8Array(seq.length+25*voices);
  bytes.set(seq);
  for(let i=0;i<voices;i++) {
    const voice=await data('fm/'+hex(i)+'.hex');
    if(voice.length!==25) throw Error('Expected 25 bytes per FM voice.');
    bytes.set(voice,seq.length+25*i);
  }
  const song=parseSong(bytes,'',base);
  song.origin='project';
  if(voices && song.voice!==base+seq.length) throw Error('FM bank address mismatch.');
  if(initialTL) song.initialTL=Uint8Array.from(initialTL);
  if(periods) {
    const envelopes=[null];
    for(let i=1;i<=13;i++) {
      const env=await data('psg/'+hex(i)+'.hex');
      if(env.includes(0x80) || env.length>65535) throw Error('Invalid PSG envelope.');
      envelopes.push(env);
    }
    song.psg={periods,envelopes};
  }
  const pool=new Map();
  if(samples.length) {
    if(song.tracks.some(t=>t.label==='FM6')) throw Error('FM6 replaces DAC.');
    for(const id of samples) {
      const pcm=await take('samples/'+hex(id)+'.pcm');
      if(!pcm.length) throw Error('Empty DAC sample.');
      pool.set(id,pcm);
    }
    song.dac=new Map();
    for(let key=0x81;key<=0x91;key++) {
      const row=await data('dac/'+hex(key)+'.hex');
      const [id,delay]=row;
      if(row.length!==2 || !pool.has(id) || !delay) throw Error('Invalid DAC assignment.');
      song.dac.set(key,{id,delay,pcm:pool.get(id)});
    }
  }
  const project=createProject(song,pool);
  if(!project.files.has(selected) || project.files.size!==applied.size)
    throw Error('Project file layout mismatch.');
  project.selected=selected;
  if(pending.has('index.js')) project.code=await text('index.js');
  for(const [path,file] of project.files) {
    file.text=applied.get(path);
    file.draft=pending.has('drafts/'+path) ? await text('drafts/'+path) : file.text;
  }
  if(pending.has('sequence.seq')) {
    const source=await text('sequence.seq');
    const rebuilt=assembleSource(song,seq.length,source);
    if(rebuilt.length!==seq.length || bytes.some((b,i)=>b!==rebuilt.song.bytes[i]))
      throw Error('Sequence source does not match applied bytes.');
    project.source=source;
  }
  if(meta.track!==undefined) {
    project.selectTrack(meta.track);
    if(pending.has('drafts/sequence.seq')) project.listing.draft=await text('drafts/sequence.seq');
  }
  if(meta.folders!==undefined && (!Array.isArray(meta.folders) || meta.folders.some(p=>typeof p!=='string')))
    throw Error('Invalid folder list.');
  project.documents=new Map((meta.folders??[]).map(path=>[path,null]));
  const effects=[];
  for(const path of pending.keys()) {
    if(path.startsWith('sfx/')) effects.push({name:path.slice(4),bytes:await take(path)});
    if(path.startsWith('workspace/')) {
      const name=path.slice(10);
      if(project.documents.has(name)) throw Error('Duplicate document path.');
      project.documents.set(name,await text(path));
    }
  }
  validateDocuments(project.documents);
  project.effects=prepareBank(effects);
  if(pending.size) throw Error('Unexpected project file.');
  return project;
}
