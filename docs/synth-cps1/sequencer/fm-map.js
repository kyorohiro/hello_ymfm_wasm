// SPDX-License-Identifier: BSD-3-Clause
import {defaultDriver,driverRecord} from './fm-preset.js';

export const refPath=ref=>typeof ref==='string'?ref:ref.path;
export const refLabel=ref=>typeof ref==='string'?ref:ref.path+' ['+ref.index+']';

export function presetRefs(files,folder='/presets') {
  const refs=[];
  const prefix=folder==='/'?'/':folder+'/';
  const paths=[...files.keys()].filter(p=>p.startsWith(prefix));
  paths.sort((a,b)=>a.localeCompare(b,'en',{numeric:true}) || (a<b?-1:a>b?1:0));
  for(const path of paths) {
    const file=files.get(path);
    if(file.kind==='opm')file.voices.forEach((_,index)=>refs.push({path,index}));
    else if(file.kind==='voice'||file.kind==='channel')refs.push(path);
  }
  return refs;
}

export function extendMap(refs,previous=[]) {
  const keys=new Set(previous.map(refLabel));
  const next=[...previous,...refs.filter(r=>!keys.has(refLabel(r)))];
  if(!next.length)throw Error('No FM presets in this folder or its subfolders.');
  if(next.length>128)throw Error(next.length+' instruments exceed the shared FM table limit of 128. Choose a smaller folder.');
  return next;
}

export function parseMap(text,checkPath) {
  const {driver,instruments}=JSON.parse(text);
  if(!['shared','4.25'].includes(driver)||!instruments||typeof instruments!=='object')throw Error('Invalid FM mapping.');
  const refs=Object.values(instruments);
  if(Object.keys(instruments).some((k,i)=>String(i)!==k))throw Error('Expected consecutive INSTR numbers starting at 0.');
  for(const ref of refs) {
    if(typeof ref!=='string'&&(!Number.isInteger(ref?.index)||ref.index<0))throw Error('Invalid OPM index.');
    if(typeof refPath(ref)!=='string')throw Error('Missing FM preset path.');
    checkPath(refPath(ref));
  }
  return extendMap(refs);
}

export function compileMap(refs,files,currentVoice,original,version='4.25') {
  const size=version==='3.50'||version==='4.25'?40:32;
  const bytes=new Uint8Array(refs.length*size);
  refs.forEach((ref,i)=>{
    const file=files.get(refPath(ref));
    try {
      let voice;
      if(typeof ref==='string'){
        if(file?.kind==='channel')voice=currentVoice(file.ch);
        if(file?.kind==='voice')voice=file.voice;
      }else if(file?.kind==='opm'){
        const opm=file.voices[ref.index];
        if(opm)voice={...opm.patch,keyMask:opm.mask,lfo:opm.lfo,
          cps1:{...defaultDriver(opm.patch),loadLfo:true}};
      }
      if(!voice)throw Error('Missing preset');
      bytes.set(driverRecord(voice,version,original?.subarray(i*size,(i+1)*size)),size*i);
    }catch(e){throw Error('INSTR '+i+' · '+refLabel(ref)+' · '+e.message);}
  });
  return bytes;
}
