// SPDX-License-Identifier: BSD-3-Clause
import {createStoredZipBytes} from '../vgm_analyzer/stored_zip.js';
import {MAX_CASSETTE_BYTES} from '../vgm_analyzer/zip_reader.js';
import {validateDocuments,projectPath} from './workspace.js';
import {checkSongName,linkCollection} from './collection.js';
import {prepareBank} from './sfx.js';
import {sonic1Drums} from './sonic1_banks.js';
import {parseSonic1,parseSong,hex} from './driver.js';
import {assembleSource} from './source.js';
import {createProject,readHex,dacAssignment} from './project.js';

export const manifestPath='smps-project.json';
const version='tetorica-smps-sonic2-2';

const sonic1Version='tetorica-smps-sonic1-1';
const sonic1GameVersion='tetorica-smps-sonic1-game-1';
const gameVersion='tetorica-smps-game-1';

function describe(project) {
  const {song,files,selected}=project;
  return {base:song.base,selected:projectPath(selected,project.folder),
    voices:[...files.keys()].filter(path=>path.startsWith('fm/')).length,
    ...(song.profile==='sonic1' && song.voice && (song.bytes.length-song.voice)%25===1
      ? {trailingByte:song.bytes.at(-1)} : {}),
    track:project.listing?.label,musicId:song.musicId};
}

export function exportProject(project) {
  const game=project.collection;
  const owner=game?.songs.find(s=>s.project.song.dac)?.project??project;
  const {song,samples}=owner;
  const manifest=game?{version:gameVersion,active:project.folder,
    songs:game.songs.map(({name,project})=>({name,...describe(project)})),
    overflow:song.psg?.overflow,priority:song.psg?.sfxPriority && Array.from(song.psg.sfxPriority)}
    :{version,...describe(project)};
  if(song.profile==='sonic1') {
    manifest.version=game?sonic1GameVersion:sonic1Version;
  }
  Object.assign(manifest,{periods:song.psg?.periods,initialTL:song.initialTL && Array.from(song.initialTL),
    samples:samples ? [...samples.keys()] : []});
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
  for(const {project:p} of game?.songs??[{project}]) {
    for(const [id,file] of p.files) {
      if(p!==owner && /^(psg|dac)\//.test(id)) continue;
      const path=projectPath(id,p.folder);
      add(path,file.text);
      if(file.draft!==file.text) add('drafts/'+path,file.draft);
    }
    const source=projectPath('sequence.seq',p.folder);
    if(p.source!==undefined) add(source,p.source);
    if(p.listing && p.listing.text!==p.listing.draft) add('drafts/'+source,p.listing.draft);
  }
  if(project.code!==undefined) add('index.js',project.code);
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
  const game=meta?.version===gameVersion || meta?.version===sonic1GameVersion;
  const legacy=meta?.version==='tetorica-smps-sonic2-1';
  const sonic1=meta?.version===sonic1Version || meta?.version===sonic1GameVersion;
  if(sonic1 && (meta.initialTL!==undefined || meta.overflow!==undefined || meta.priority!==undefined)) throw Error('Invalid Sonic 1 metadata.');
  if(!legacy && !game && !sonic1 && meta?.version!==version) throw Error('Unsupported SMPS project version.');
  const {periods,initialTL,samples}=meta;
  if((periods!==undefined && !vector(periods,70,65535)) ||
     (initialTL!==undefined && !vector(initialTL,4,255)) ||
     !Array.isArray(samples) || samples.length>7 || new Set(samples).size!==samples.length ||
     samples.some(id=>!integer(id,0x87) || id<0x81)) throw Error('Invalid SMPS project metadata.');
  if(game && (!Array.isArray(meta.songs) || !meta.songs.length || meta.songs.length>512 ||
      (meta.overflow!==undefined && !vector(meta.overflow,10,65535)) ||
      (meta.priority!==undefined && !vector(meta.priority,81,255)))) throw Error('Invalid game metadata.');
  // Only the first eligible song consumes each shared bank from the ZIP.
  let sharedPSG,sharedDAC;
  const pool=new Map();
  async function readSong(info,folder) {
    const {base,voices,musicId}=info;
    const tail=sonic1 && info.trailingByte!==undefined;
    if(sonic1 && (base!==0 || musicId!==undefined || (tail && !integer(info.trailingByte,255))))
      throw Error('Invalid Sonic 1 metadata.');
    if(!integer(base,65535) || !integer(voices,2621) || (musicId!==undefined && !integer(musicId,255)))
      throw Error('Invalid song metadata.');
    const pathFor=id=>legacy?id:projectPath(id,folder);
    const selected=legacy?info.selected:folder && info.selected.startsWith(folder+'/')
      ?info.selected.slice(folder.length+1):String(info.selected).replace(/^(sequences|tables)\//,'');
    if(pathFor(selected)!==info.selected) throw Error('Invalid selected file.');
    const applied=new Map();
    async function data(path) {
      const value=await text(pathFor(path));
      applied.set(path,value);
      return readHex(value);
    }
    const seq=await data('sequence.hex');
    if(seq.length+25*voices+Number(tail)>65536-base) throw Error('Project exceeds Z80 address space.');
    const bytes=new Uint8Array(seq.length+25*voices+Number(tail));
    bytes.set(seq);
    for(let i=0;i<voices;i++) {
      const voice=await data('fm/'+hex(i)+'.hex');
      if(voice.length!==25) throw Error('Expected 25 bytes per FM voice.');
      bytes.set(voice,seq.length+25*i);
    }
    if(tail) bytes[bytes.length-1]=info.trailingByte;
    const song=sonic1?parseSonic1(bytes):parseSong(bytes,'',base);
    if(sonic1 && song.voice!==seq.length) throw Error('Invalid Sonic 1 bank boundary.');
    song.origin='project';
    if(voices && song.voice!==base+seq.length) throw Error('FM bank address mismatch.');
    if(initialTL) song.initialTL=Uint8Array.from(initialTL);
    song.musicId=musicId;
    if(periods && !sharedPSG) {
      const envelopes=[null];
      for(let i=1;i<=(sonic1?9:13);i++) {
        const env=await data('psg/'+hex(i)+'.hex');
        if(env.includes(0x80) || env.length>65535) throw Error('Invalid PSG envelope.');
        envelopes.push(env);
      }
      sharedPSG={periods,envelopes};
      if(sonic1) sharedPSG.sonic1=true;
      if(game && meta.overflow) sharedPSG.overflow=meta.overflow;
      if(game && meta.priority) sharedPSG.sfxPriority=Uint8Array.from(meta.priority);
    }
    const useDAC=samples.length && !song.tracks.some(t=>t.label==='FM6');
    if(useDAC && !sharedDAC) {
      for(const id of samples) {
        const pcm=await take('samples/'+hex(id)+'.pcm');
        if(!pcm.length) throw Error('Empty DAC sample.');
        pool.set(id,pcm);
      }
      sharedDAC=new Map();
      const keys=sonic1?sonic1Drums:Array.from({length:17},(_,i)=>129+i);
      for(const key of keys) {
        const row=await data('dac/'+hex(key)+'.hex');
        const [id,delay]=row;
        if(row.length!==2 || !pool.has(id) || !delay) throw Error('Invalid DAC assignment.');
        sharedDAC.set(key,dacAssignment(pool,row,sonic1));
      }
    }
    if(sharedPSG) song.psg=sharedPSG;
    if(useDAC) song.dac=sharedDAC;
    const project=createProject(song,useDAC?pool:undefined);
    if(!project.files.has(selected) || [...applied.keys()].some(id=>!project.files.has(id)))
      throw Error('Project file layout mismatch.');
    project.selected=selected;

    for(const [path,file] of project.files) {
      if(!applied.has(path)) continue;
      file.text=applied.get(path);
      file.draft=pending.has('drafts/'+pathFor(path)) ? await text('drafts/'+pathFor(path)) : file.text;
    }
    if(pending.has(pathFor('sequence.seq'))) {
      const source=await text(pathFor('sequence.seq'));
      const rebuilt=assembleSource(song,seq.length,source);
      if(rebuilt.length!==seq.length || bytes.some((b,i)=>b!==rebuilt.song.bytes[i]))
        throw Error('Sequence source does not match applied bytes.');
      project.source=source;
    }
    if(info.track!==undefined) {
      project.selectTrack(info.track);
      if(pending.has('drafts/'+pathFor('sequence.seq'))) project.listing.draft=await text('drafts/'+pathFor('sequence.seq'));
    }
    return project;
  }
  const songs=[],names=new Set();
  for(const info of game?meta.songs:[meta]) {
    const name=game?checkSongName(info.name):'';
    if(names.has(name.toLowerCase())) throw Error('Duplicate song folder.');
    names.add(name.toLowerCase());
    songs.push({name,project:await readSong(info,game?'songs/'+name:undefined)});
  }
  if(samples.length && !sharedDAC) throw Error('FM6 replaces DAC.');
  const project=songs[0].project;
  if(pending.has('index.js')) project.code=await text('index.js');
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
  // Older projects could use these two names for personal documents.
  if(legacy) for(const name of [...project.documents.keys()].filter(p=>/^(tables|sequences)$/i.test(p))) {
    let dest='old-'+name;
    while(project.documents.has(dest)) dest='old-'+dest;
    for(const [path,value] of project.documents) if(path===name || path.startsWith(name+'/')) {
      project.documents.delete(path);
      project.documents.set(dest+path.slice(name.length),value);
    }
  }
  validateDocuments(project.documents);
  if(sonic1 && effects.length) throw Error('Sonic 1 SFX are unsupported.');
  project.effects=prepareBank(effects);
  if(pending.size) throw Error('Unexpected project file.');
  if(!game) return project;
  const collection=linkCollection(songs);
  const active=collection.songs.find(s=>s.project.folder===meta.active);
  if(!active) throw Error('Unknown active song.');
  return active.project;
}
