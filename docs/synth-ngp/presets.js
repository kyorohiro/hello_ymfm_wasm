import {registerFile,removeFile,selectFile,registerWriter,editText,workingText} from './files.js';
// SPDX-License-Identifier: BSD-3-Clause
import {createVirtualFileSystem} from '../js/tetorica_virtual_files/filesystem.js';

export function capturePreset(regs,ch){
  const [right,left]=regs;
  const attenuation=[left[ch*2+1],right[ch*2+1]];
  if(ch<3)return {version:1,kind:'tone',period:left[ch*2],attenuation};
  return {version:1,kind:'noise',mode:right[6]&4?'white':'periodic',clock:right[6]&3,period:right[4],attenuation};
}
export function validatePreset(p){
  const inRange=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
  if(p?.version!==1||!['tone','noise'].includes(p.kind)||!inRange(p.period,1023)||
    !Array.isArray(p.attenuation)||p.attenuation.length!==2||!p.attenuation.every(n=>inRange(n,15))||
    (p.kind==='noise'&&(!['white','periodic'].includes(p.mode)||!inRange(p.clock,3))))throw Error('Invalid T6W28 preset.');
  return p;
}

export const presetStorageKey='tetorica-ngp-t6w28:presets';
export const channelPaths=['ch1','ch2','ch3','noise'].map(name=>'/presets/'+name+'.json');
export function setupPresetFiles({capture,apply,restore}){
  const el=id=>document.getElementById(id);
  const fs=createVirtualFileSystem(), key=presetStorageKey;
  function read(path,working=true){
    const file=fs.get(path);
    if(!file)throw Error('Preset file not found: '+path);
    return validatePreset(JSON.parse(working?workingText(path,file.data):file.data));
  }
  function render(){
    for(const {path} of fs.list())registerFile(path,()=>{
        try{apply(read(path),path);el('preset-status').textContent='Loaded '+path;}
        catch(error){el('preset-status').textContent=error.message;}
    });
  }
  try{
    const saved=localStorage.getItem(key);
    if(saved)fs.restore(JSON.parse(saved));
  }catch(error){el('preset-status').textContent=error.message;}
  function write(path,p){
    const data=JSON.stringify(validatePreset(p),null,2);
    if(fs.get(path)?.data!==data)fs.writeText(path,data);
  }
  function persist(){localStorage.setItem(key,JSON.stringify(fs.snapshot()));}
  registerWriter('.json',(path,text)=>{
    const before=fs.get(path);
    fs.writeText(path,text);
    try{persist();}catch(error){if(before)fs.writeText(path,before.data);else fs.delete(path);throw error;}
  },path=>restore(read(path,false),path));
  function edit(path,preset){
    editText(path,JSON.stringify(validatePreset(preset),null,2),fs.get(path)?.data);
  }
  const restoredNoise=fs.has(channelPaths[3]);
  for(const [ch,path] of channelPaths.entries()){
    if(!fs.has(path))write(path,ch<3?{version:1,kind:'tone',period:256,attenuation:[5,5]}:
      {version:1,kind:'noise',mode:'white',clock:3,period:32,attenuation:[5,5]});
  }
  render();
  function saveCopy(){
    const {preset,name}=capture();
    let leaf=prompt('Preset filename',name+'.json')?.trim();
    if(!leaf)return;
    if(!leaf.endsWith('.json'))leaf+='.json';
    const path='/presets/'+leaf;
    if(/[\/\\]/u.test(leaf)||fs.has(path))throw Error('Choose an unused preset filename.');
    write(path,preset);persist();render();
    if(el('files').hidden)el('files-toggle').click();
    selectFile(path);
    apply(read(path),path);
    el('preset-status').textContent='Saved '+path;
  }
  el('save-preset').onclick=()=>{try{saveCopy();}catch(error){el('preset-status').textContent=error.message;}};
  return {read,restoredNoise,list:()=>fs.list().map(file=>({...file,data:workingText(file.path,file.data)})),edit,editFile(action,path,dest){
    if(dest){
      if(fs.has(dest)||!/^\/presets\/[^/\\]+\.json$/u.test(dest))throw Error('Choose an unused preset filename.');
      write(dest,read(path));
    }
    if(action!=='duplicate'){fs.delete(path);removeFile(path);}
    persist();render();
  }};
}
