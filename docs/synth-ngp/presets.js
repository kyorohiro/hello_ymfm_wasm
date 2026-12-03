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
export function setupPresetFiles({capture,apply}){
  const el=id=>document.getElementById(id);
  const fs=createVirtualFileSystem(), key=presetStorageKey;
  function read(path){
    const file=fs.get(path);
    if(!file)throw Error('Preset file not found: '+path);
    return validatePreset(JSON.parse(file.data));
  }
  function render(){
    el('preset-files').replaceChildren(...fs.list().map(({path})=>{
      const button=document.createElement('button');
      button.textContent=path;
      button.onclick=()=>{
        try{apply(read(path));el('preset-status').textContent='Loaded '+path;}
        catch(error){el('preset-status').textContent=error.message;}
      };
      return button;
    }));
  }
  try{
    const saved=localStorage.getItem(key);
    if(saved)fs.restore(JSON.parse(saved));
  }catch(error){el('preset-status').textContent=error.message;}
  render();
  el('save-preset').onclick=()=>{
    try{
      const {preset,name}=capture();
      let path='/presets/'+name+'.json';
      for(let n=2;fs.has(path);n++)path='/presets/'+name+'-'+n+'.json';
      fs.writeText(path,JSON.stringify(preset,null,2));
      render();
      el('files').hidden=false;el('files').open=true;
      localStorage.setItem(key,JSON.stringify(fs.snapshot()));
      el('preset-status').textContent='Saved '+path;
    }catch(error){el('preset-status').textContent=error.message;}
  };
  return {read,list:()=>fs.list()};
}
