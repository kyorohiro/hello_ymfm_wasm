import {workingKey} from './files.js';
import {defaults,isSamplePath,prepareSamples} from './samples.js';
// SPDX-License-Identifier: BSD-3-Clause
import {createPlaygroundCassetteZip,loadPlaygroundCassette} from '../playground/playground_cassette.js';
import {createVirtualFileSystem} from '../js/tetorica_virtual_files/filesystem.js';
import {draftKey,examples,isUserScript,userScriptsKey} from './code.js';
import {channelPaths,presetStorageKey,validatePreset} from './presets.js';

async function readCassette(file){
  if(file.size>16*1024*1024)throw Error('Cassette exceeds 16 MiB.');
  const archive=await loadPlaygroundCassette(await file.arrayBuffer());
  if(archive.metadata.ngpT6w28?.version!==1)throw Error('Choose a Tetorica NGP T6W28 cassette.');
  const decoder=new TextDecoder('utf-8',{fatal:true});
  const scripts=new Map(), userScripts=[], presets=[];
  const wav=[];let assignments=defaults();
  for(const [name,bytes] of archive.files){
    if(name==='metadata.json')continue;
    const path='/'+name;
    if(isSamplePath(path)){wav.push({path,data:bytes});continue;}
    const data=decoder.decode(bytes);
    if(path==='/dac.json'){assignments=JSON.parse(data);continue;}
    if(examples.includes(path))scripts.set(path,data);
    else if(isUserScript(path))userScripts.push([path,data]);
    else if(/^presets\/[^/]+\.json$/u.test(name)){
      const preset=validatePreset(JSON.parse(data));
      const channel=channelPaths.indexOf(path);
      if(channel>=0&&(channel===3)!==(preset.kind==='noise'))throw Error('Wrong voice type for '+path);
      presets.push({path,data});
    }else throw Error('Unexpected cassette file: '+name);
  }
  if(['/examples/noise-clock.js','/examples/pocket-groove.js'].some(file=>!scripts.has(file)))throw Error('Cassette is missing an example script.');
  const entries=Array.from(scripts,([path,text])=>[draftKey(path),text]);
  for(const path of examples)if(!scripts.has(path))entries.push([draftKey(path),null]);
  entries.push([userScriptsKey,JSON.stringify(userScripts)]);
  entries.push([presetStorageKey,JSON.stringify(createVirtualFileSystem(presets).snapshot())]);
  await prepareSamples(wav,assignments);
  return {entries,sampleState:{files:wav,assignments}};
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

export function setupCassette(listScripts,listPresets,samples){
  const el=id=>document.getElementById(id);
  const status=el('cassette-status'),picker=el('cassette-file');
  async function replace(entries,state){
    await samples.idle();
    const previous=samples.snapshot();
    await samples.store(state);
    try{storeCassette([...entries,[workingKey,null]]);}catch(error){await samples.store(previous);throw error;}
    location.reload();
  }
  el('new-cassette').onclick=async()=>{
    if(!confirm('Start a new cassette? This clears saved presets, samples, scripts and loaded tracks, and restores the factory examples.'))return;
    try{
      const keys=[...examples.map(draftKey),userScriptsKey,presetStorageKey];
      await replace(keys.map(key=>[key,null]),{files:[],assignments:defaults()});
    }catch(error){status.textContent=error.message;}
  };
  el('export-cassette').onclick=async()=>{
    try{
      await samples.idle();
      const state=samples.snapshot();
      const files=[...await listScripts(),...listPresets(),...state.files,{path:"/dac.json",type:"text",data:JSON.stringify(state.assignments,null,2)}];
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
      const {entries,sampleState}=await readCassette(file);
      if(!confirm('Replace samples, DAC assignments, presets and JavaScript files, then reload the synth?'))return;
      await replace(entries,sampleState);
    }catch(error){status.textContent=error.message;}
  };
}
