// SPDX-License-Identifier: BSD-3-Clause
import {parseSonic1,parseSong} from './driver.js';
import {createProject} from './project.js';

export function checkSongName(name) {
  if(typeof name!=='string' || !name.trim() || /^\.{1,2}$/.test(name) || /[\\/\x00-\x1f]/.test(name))
    throw Error('Invalid song folder name.');
  return name;
}

export function checkSonic1Bank(song) {
  const size=song.bytes.length-song.voice;
  if(!song.voice || !song.tracks.some(t=>t.label.startsWith('FM')) || size<25 || size%25>1)
    throw Error('Cannot separate this FM bank. Choose a retail SMP with a local FM bank.');
}

export async function openCollection(entries,progress=()=>{},profile='sonic2') {
  const sonic1=profile==='sonic1';
  if(!entries.length || entries.length>512) throw Error('Choose 1–512 songs.');
  const names=new Set(),projects=[];
  for(const entry of entries) {
    const stem=checkSongName(entry.path.split('/').pop().replace(sonic1?/\.smp$/i:/\.sm2$/i,''));
    let name=stem;
    for(let i=2;names.has(name.toLowerCase());i++) name=stem+' ('+i+')';
    names.add(name.toLowerCase());
    progress(projects.length+1,entries.length);
    try {
      const bytes=await entry.read();
      const song=sonic1?parseSonic1(bytes):parseSong(bytes,entry.path);
      if(sonic1) checkSonic1Bank(song);
      const {psg,dac,initialTL,musicId}=entry;
      Object.assign(song,{psg,initialTL,musicId,dac:song.tracks.some(t=>t.label==='FM6')?null:dac});
      const project=createProject(song);
      try { project.selectTrack('Source'); } catch { /* Hex is still editable. */ }
      project.effects=entry.effects;
      projects.push({name,project});
    } catch(error) { throw Error(entry.path+' · '+error.message); }
  }
  return linkCollection(projects);
}

// Each SMP or SM2 owns its sequence and FM bank. The game owns one set of driver tables.
// Share draft objects as well as applied data, including when switching songs.
export function linkCollection(songs) {
  const owner=(songs.find(s=>s.project.song.dac)??songs[0]).project;
  const first=songs[0].project;
  if([...first.documents?.keys()??[]].some(path=>/^(songs|samples)(\/|$)/i.test(path)))
    throw Error('Document conflicts with a game folder.');
  const collection={songs,owner,documents:first.documents??new Map(),effects:first.effects,code:first.code};
  const entries=songs.map(({name,project})=>{
    const {song}=project;
    if(song.profile!==first.song.profile) throw Error('Mixed SMPS drivers.');
    const entry={path:name+(song.profile==='sonic1'?'.smp':'.sm2'),profile:song.profile,read:()=>song.bytes,projects:new Map([[song.base,project]]),
      musicId:song.musicId,initialTL:song.initialTL,collection,project};
    project.folder='songs/'+name;
    project.collection=collection;
    for(const key of ['documents','effects','code'])
      Object.defineProperty(project,key,{get:()=>collection[key],set:value=>{collection[key]=value;}});
    for(const id of project.files.keys()) if(/^(psg|dac)\//.test(id)) {
      const file=(id.startsWith('psg/')?first:owner).files.get(id);
      if(!file) throw Error('Inconsistent shared table '+id);
      project.files.set(id,file);
    }
    if(project.song.dac) project.samples=owner.samples;
    return entry;
  });
  collection.sync=({psg,dac})=>{
    for(const entry of entries) {
      entry.psg=entry.project.song.psg=psg;
      if(entry.project.song.dac && dac) entry.dac=entry.project.song.dac=dac;
    }
  };
  collection.sync(owner.song);
  collection.entries=entries;
  return collection;
}
