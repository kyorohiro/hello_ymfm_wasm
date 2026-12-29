// SPDX-License-Identifier: BSD-3-Clause
import {createStoredZipBytes} from '../vgm_analyzer/stored_zip.js';
import {MAX_CASSETTE_BYTES} from '../vgm_analyzer/zip_reader.js';
import {saveSounds,restoreSounds} from './sonic3_sounds.js';
import {sonic3Folder,sonic3LockOn} from './sonic3_folder.js';
import {sonic3Edit} from './sonic3_edit.js';

export const sonic3Manifest='smps-sonic3.json';

export function sonic3Sources(collection) {
  return [...collection.songs].sort(([a],[b])=>a-b).map(([musicId,item])=>
    ({path:item.path,profile:'sonic3',collection,musicId}));
}

export function saveSonic3(sources,{collection,musicId}) {
  const edits=[];
  for(const item of sources) {
    if(item.collection!==collection || !item.edit) continue;
    const {applied,changed,dirty,text,source}=item.edit;
    if(!changed && !dirty && !source) continue;
    edits.push({id:item.musicId,applied:changed?applied:undefined,
      hex:text!==applied?text:undefined,
      track:source?.label,draft:source?.draft});
  }
  const data=new TextEncoder().encode(JSON.stringify({version:collection.lockOn?2:1,active:musicId,edits,sounds:saveSounds(collection)}));
  const files=[{name:sonic3Manifest,data}];
  for(const [name,bytes] of collection.originals) {
    if(name.includes('\\')) throw Error('Invalid Sonic 3 asset path');
    files.push({name:'original/'+name,data:bytes});
  }
  const zip=createStoredZipBytes(files);
  if(zip.length>MAX_CASSETTE_BYTES) throw Error('Project ZIP exceeds 16 MiB.');
  return zip;
}

export async function openSonic3(items) {
  const files=[];
  let meta;
  for(const entry of items) {
    if(entry.path===sonic3Manifest && meta===undefined)
      meta=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await entry.read()));
    else if(entry.path.startsWith('original/'))
      files.push([entry.path.slice(9),await entry.read()]);
    else throw Error('Unexpected Sonic 3 ZIP entry '+entry.path);
  }
  if(![1,2].includes(meta?.version) || !Array.isArray(meta.edits)) throw Error('Invalid Sonic 3 project');
  const cart=prefix=>files.filter(([path])=>path.startsWith(prefix)).map(([path,data])=>[path.slice(prefix.length),data]);
  const folder=meta.version===2?await sonic3LockOn(cart('SK/'),cart('S3/')):await sonic3Folder(files);
  restoreSounds(folder,meta.sounds);
  const entries=sonic3Sources(folder);
  const index=entries.findIndex(s=>s.musicId===meta.active);
  if(index<0) throw Error('Missing active Sonic 3 song');
  // Stage all applied bytes before probing any track that reads a neighbouring bank span.
  for(const {id,applied,hex,track,draft} of meta.edits) {
    const item=entries.find(s=>s.musicId===id);
    if(!item || item.edit || [applied,hex,track,draft].some(v=>v!==undefined && typeof v!=='string')
      || (track===undefined)!==(draft===undefined)) throw Error('Invalid Sonic 3 edit');
    item.edit=sonic3Edit(folder,id);
    if(applied!==undefined) folder.songs.set(id,item.edit.parse(applied));
  }
  for(const {id,applied,hex,track,draft} of meta.edits) {
    const item=entries.find(s=>s.musicId===id);
    const edit=item.edit;
    if(applied!==undefined) {
      edit.text=applied;
      edit.apply();
    }
    if(hex!==undefined) edit.text=hex;
    if(track!==undefined) edit.openTrack(track).draft=draft;
    item.modified=edit.changed || edit.dirty;
  }
  return {entries,index};
}
