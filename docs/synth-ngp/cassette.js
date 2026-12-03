// SPDX-License-Identifier: BSD-3-Clause
import {createPlaygroundCassetteZip,loadPlaygroundCassette} from '../playground/playground_cassette.js';
import {createVirtualFileSystem} from '../js/tetorica_virtual_files/filesystem.js';
import {draftKey,examples,isUserScript,userScriptsKey} from './code.js';
import {presetStorageKey,validatePreset} from './presets.js';

async function readCassette(file){
  if(file.size>16*1024*1024)throw Error('Cassette exceeds 16 MiB.');
  const archive=await loadPlaygroundCassette(await file.arrayBuffer());
  if(archive.metadata.ngpT6w28?.version!==1)throw Error('Choose a Tetorica NGP T6W28 cassette.');
  const decoder=new TextDecoder('utf-8',{fatal:true});
  const scripts=new Map(), userScripts=[], presets=[];
  for(const [name,bytes] of archive.files){
    if(name==='metadata.json')continue;
    const path='/'+name,data=decoder.decode(bytes);
    if(examples.includes(path))scripts.set(path,data);
    else if(isUserScript(path))userScripts.push([path,data]);
    else if(/^presets\/[^/]+\.json$/u.test(name)){
      validatePreset(JSON.parse(data));
      presets.push({path,data});
    }else throw Error('Unexpected cassette file: '+name);
  }
  if(scripts.size!==examples.length)throw Error('Cassette is missing an example script.');
  const entries=Array.from(scripts,([path,text])=>[draftKey(path),text]);
  entries.push([userScriptsKey,JSON.stringify(userScripts)]);
  entries.push([presetStorageKey,JSON.stringify(createVirtualFileSystem(presets).snapshot())]);
  return entries;
}

function storeCassette(entries){
  const previous=[];
  try{
    for(const [key,value] of entries){
      const old=localStorage.getItem(key);
      if(value===null)localStorage.removeItem(key);
      else localStorage.setItem(key,value);
      previous.push([key,old]);
    }
  }catch(error){
    for(const [key,old] of previous.reverse()){
      if(old===null)localStorage.removeItem(key);
      else localStorage.setItem(key,old);
    }
    throw error;
  }
}

export function setupCassette(listScripts,listPresets){
  const el=id=>document.getElementById(id);
  const status=el('cassette-status'),picker=el('cassette-file');
  el('new-cassette').onclick=()=>{
    if(!confirm('Start a new cassette? This clears saved presets, scripts and loaded tracks, and restores the factory examples.'))return;
    try{
      const keys=[...examples.map(draftKey),userScriptsKey,presetStorageKey];
      storeCassette(keys.map(key=>[key,null]));
      location.reload();
    }catch(error){status.textContent=error.message;}
  };
  el('export-cassette').onclick=async()=>{
    try{
      const files=[...await listScripts(),...listPresets()];
      const zip=createPlaygroundCassetteZip(files,{metadata:{ngpT6w28:{version:1}}});
      const url=URL.createObjectURL(new Blob([zip],{type:'application/zip'}));
      const link=document.createElement('a');
      link.href=url;link.download='tetorica-ngp-t6w28.cassette.zip';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
      el('menu').open=false;status.textContent='Cassette exported.';
    }catch(error){status.textContent=error.message;}
  };
  el('import-cassette').onclick=()=>picker.click();
  picker.onchange=async()=>{
    const file=picker.files[0];picker.value='';
    if(!file)return;
    try{
      const entries=await readCassette(file);
      if(!confirm('Replace saved presets and JavaScript files, then reload the synth?'))return;
      storeCassette(entries);
      location.reload();
    }catch(error){status.textContent=error.message;}
  };
}
