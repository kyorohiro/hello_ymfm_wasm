// SPDX-License-Identifier: BSD-3-Clause
import {decodeSampleWav} from '../js/playground_sample_edit.js';
import {makePercussion,PCM_RATE} from './dac.js';
import {registerFile} from './files.js';

const kit=makePercussion();
export const defaults=()=>['kick','rim'].map(sample=>({sample,rate:PCM_RATE}));
export async function prepareSamples(files,assignments=defaults()){
  const library=new Map();
  let size=0;
  for(const {path,data} of files){
    if(!/^\/samples\/[^/\\]+\.wav$/iu.test(path)||library.has(path))throw Error('Invalid sample path: '+path);
    size+=data.byteLength;
    if(size>15*1024*1024)throw Error('Sample library exceeds 15 MiB.');
    if(String.fromCharCode(...data.subarray(8,12))!=='WAVE')throw Error('Choose a WAV file: '+path);
    const {channels,sampleRate}=await decodeSampleWav(data);
    const pcm=Uint8Array.from(channels[0],(_,i)=>{
      let sum=0;
      for(const channel of channels)sum+=channel[i];
      return Math.max(0,Math.min(255,Math.round(128+128*sum/channels.length)));
    });
    library.set(path,{data,pcm,rate:sampleRate});
  }
  if(!Array.isArray(assignments)||assignments.length!==2||assignments.some(a=>!a||
    !(Object.hasOwn(kit,a.sample)||library.has(a.sample))||
    !Number.isInteger(a.rate)||a.rate<1||a.rate>768000))throw Error('Invalid DAC assignments.');
  return {library,assignments};
}

function database(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('tetorica-ngp-samples',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('project');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
export function setupSamples(){
  const el=id=>document.getElementById(id);
  let library=new Map(),assignments=defaults();
  const sides=['left','right'];
  const files=()=>Array.from(library,([path,{data}])=>({path,data,type:'binary'}));
  const db=database();
  async function store(state){
    const conn=await db;
    return new Promise((resolve,reject)=>{
      const tx=conn.transaction('project','readwrite');
      tx.objectStore('project').put(state,'dac');
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
    });
  }
  const snapshot=()=>({files:files(),assignments:structuredClone(assignments)});
  function render(){
    for(const [i,side] of sides.entries()){
      const select=el('sample-'+side),rate=el('rate-'+side);
      select.replaceChildren(...[...Object.keys(kit),...library.keys()].map(path=>new Option(path.split('/').pop(),path)));
      select.value=assignments[i].sample;rate.value=assignments[i].rate;
    }
    for(const path of library.keys())registerFile(path,()=>{
      el('dac-tab').click();el('sample-info').textContent=path+' · '+library.get(path).rate+' Hz';
    });
  }
  const ready=db.then(conn=>new Promise((resolve,reject)=>{
    const read=conn.transaction('project').objectStore('project').get('dac');
    read.onsuccess=()=>resolve(read.result);read.onerror=()=>reject(read.error);
  })).then(async state=>{
    if(state)({library,assignments}=await prepareSamples(state.files,state.assignments));
    render();
  }).catch(error=>{render();el('sample-info').textContent=error.message;});
  let queue=ready;
  function edit(fn){
    queue=queue.then(fn).catch(error=>{render();el('sample-info').textContent=error.message;});
  }
  for(const [i,side] of sides.entries()){
    const select=el('sample-'+side),rate=el('rate-'+side);
    function change(sample,hz){
      edit(async()=>{
        if(!Number.isInteger(hz)||hz<1||hz>768000)throw Error('Rate must be 1–768000 Hz.');
        const state=snapshot();state.assignments[i]={sample,rate:hz};
        await store(state);assignments=state.assignments;render();
      });
    }
    select.onchange=()=>{change(select.value,library.get(select.value)?.rate??PCM_RATE);select.blur();};
    rate.onchange=()=>change(select.value,rate.valueAsNumber);
  }
  const picker=el('wav-file');
  for(const id of ['pick-wav','import-wav'])el(id).onclick=()=>{el('menu').open=false;picker.click();};
  picker.onchange=()=>{
    const incoming=Array.from(picker.files);picker.value='';
    edit(async()=>{
      const list=files();
      if(incoming.reduce((n,f)=>n+f.size,list.reduce((n,f)=>n+f.data.byteLength,0))>15*1024*1024)throw Error('Sample library exceeds 15 MiB.');
      for(const file of incoming){
        const path='/samples/'+file.name;
        if(list.some(f=>f.path===path))throw Error('Sample already exists: '+path);
        list.push({path,data:new Uint8Array(await file.arrayBuffer())});
      }
      const next=await prepareSamples(list,assignments);
      await store({files:list,assignments});
      library=next.library;render();
      el('sample-info').textContent=incoming.map(f=>f.name).join(', ');
    });
  };
  return {idle:()=>queue,snapshot,store,files,
    voice(side,path=assignments[side].sample){
      const data=library.get(path),pcm=data?.pcm??(Object.hasOwn(kit,path)?kit[path]:null);
      if(!pcm)throw Error('Unknown DAC sample: '+path);
      return {path,pcm,rate:path===assignments[side].sample?assignments[side].rate:data?.rate??PCM_RATE};
    }
  };
}
