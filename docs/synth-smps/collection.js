// SPDX-License-Identifier: BSD-3-Clause
import {parseSong} from './driver.js';
import {createProject} from './project.js';

export function checkSongName(name) {
  if(typeof name!=='string' || !name.trim() || /^\.{1,2}$/.test(name) || /[\\/\x00-\x1f]/.test(name))
    throw Error('Invalid song folder name.');
  return name;
}

export async function openCollection(entries,progress=()=>{}) {
  const names=new Set(),projects=[];
  for(const entry of entries) {
    const stem=checkSongName(entry.path.split('/').pop().replace(/\.sm2$/i,''));
    let name=stem;
    for(let i=2;names.has(name.toLowerCase());i++) name=stem+' ('+i+')';
    names.add(name.toLowerCase());
    progress(projects.length+1,entries.length);
    try {
      const song=parseSong(await entry.read(),entry.path);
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

// SM2 owns its sequence and FM bank. The game owns one set of driver tables.
// Share draft objects as well as applied data, including when switching songs.
export function linkCollection(songs) {
  const owner=(songs.find(s=>s.project.song.dac)??songs[0]).project;
  const first=songs[0].project;
  if([...first.documents?.keys()??[]].some(path=>/^(songs|samples)(\/|$)/i.test(path)))
    throw Error('Document conflicts with a game folder.');
  const collection={songs,owner,documents:first.documents??new Map(),effects:first.effects,code:first.code};
  const entries=songs.map(({name,project})=>{
    const {song}=project;
    const entry={path:name+'.sm2',read:()=>song.bytes,projects:new Map([[song.base,project]]),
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
