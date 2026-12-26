// SPDX-License-Identifier: BSD-3-Clause
import {createSynthProjectStore} from '../../synth/synth_project_store.js';
import {openProject,saveProject} from './files.js';

// Whitelist the local state. Analyzer sessions contain the original GBS bytes.
export function snapshot(projects,active){
  return {active,items:projects.map(({fs,song,path,channel,dirty})=>({
    files:saveProject(fs),song,path,channel,dirty
  }))};
}
export function restore(data){
  if(!Array.isArray(data.items)||!Number.isInteger(data.active)||!data.items[data.active])
    throw Error('Invalid saved project list');
  const items=data.items.map(({files,song,path,channel,dirty})=>{
    const fs=openProject(files);
    if(!fs.get(song)||!song.endsWith('.seq')||(path&&!fs.get(path))||(![1,2,3].includes(channel)&&!(channel===4&&JSON.parse(fs.get('/project.json').data).profile==='ffl3')))
      throw Error('Invalid saved project selection');
    return {fs,song,path,channel,dirty};
  });
  return {active:data.active,items};
}
export async function localProjects(){
  try{
    if(!globalThis.indexedDB)throw Error('IndexedDB unavailable');
    const store=createSynthProjectStore({name:'tetorica-square-gb-sd-projects'});
    const raw=await store.read();
    return {store,data:raw?restore(raw):null};
  }catch(error){
    // Do not overwrite unreadable data with the starter project.
    return {error};
  }
}
