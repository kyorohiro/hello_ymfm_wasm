// SPDX-License-Identifier: BSD-3-Clause
import {decodeSampleWav} from '../js/playground_sample_edit.js';
import {registerFile} from './files.js';

const factoryPaths=['/presets/dac/kick.wav','/presets/dac/rim.flac','/presets/dac/phrase.wav'];
const resolvePath=path=>path==='kick'?factoryPaths[0]:path==='rim'?factoryPaths[1]:path;
export const defaults=()=>factoryPaths.slice(0,2).map(sample=>({sample,rate:8000}));
export const isSamplePath=path=>factoryPaths.includes(path)||/^\/samples\/[^/\\]+\.(wav|flac)$/iu.test(path);

async function decodeFile(path,data){
  if(!/\.flac$/i.test(path))return decodeSampleWav(data);
  // Native FLAC starts with STREAMINFO. Decode at its source rate so that a
  // stored DAC rate also reproduces the original duration after re-import.
  if(data.length<42||String.fromCharCode(...data.subarray(0,4))!=='fLaC'||
     (data[4]&127)!==0||data[5]!==0||data[6]!==0||data[7]!==34)throw Error('Invalid FLAC header: '+path);
  const rate=(data[18]<<12)|(data[19]<<4)|(data[20]>>4);
  try{
    const context=new OfflineAudioContext(1,1,rate);
    const audio=await context.decodeAudioData(data.slice().buffer);
    return {sampleRate:audio.sampleRate,channels:Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i))};
  }catch(error){throw Error('Could not decode '+path+' ('+rate+' Hz): '+error.message);}
}

export async function prepareSamples(files,assignments=defaults()){
  const library=new Map(),all=[...files];
  for(const path of factoryPaths){
    if(all.some(file=>file.path===path))continue;
    const response=await fetch(new URL('.'+path,import.meta.url));
    if(!response.ok)throw Error('Could not load '+path);
    all.push({path,data:new Uint8Array(await response.arrayBuffer())});
  }
  let size=0;
  for(const {path,data} of all){
    if(!isSamplePath(path)||library.has(path))throw Error('Invalid sample path: '+path);
    size+=data.byteLength;
    if(size>15*1024*1024)throw Error('Sample library exceeds 15 MiB.');
    const {channels,sampleRate}=await decodeFile(path,data);
    const pcm=Uint8Array.from(channels[0],(_,i)=>{
      let sum=0;
      for(const channel of channels)sum+=channel[i];
      return Math.max(0,Math.min(255,Math.round(128+128*sum/channels.length)));
    });
    library.set(path,{data,pcm,rate:sampleRate});
  }
  if(!Array.isArray(assignments)||assignments.length!==2||assignments.some(a=>!a||
    !library.has(resolvePath(a.sample))||
    !Number.isInteger(a.rate)||a.rate<1||a.rate>768000))throw Error('Invalid DAC assignments.');
  return {library,assignments:assignments.map(a=>({...a,sample:resolvePath(a.sample)}))};
}

function database(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('tetorica-ngp-samples',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('project');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
const maxDacRate=768000;
function displaySweep(slider,hz){
  slider.value=Math.round(1000*Math.log(hz)/Math.log(maxDacRate));
  slider.setAttribute('aria-valuetext',hz+' Hz');
}
export function setupSamples(previews,onLiveRate){
  const el=id=>document.getElementById(id);
  let library=new Map(),assignments=defaults();
  const sides=['left','right'];
  const liveRates=[null,null];
  function setRate(side,hz){
    if(!Number.isInteger(hz)||hz<1||hz>maxDacRate)throw RangeError('Rate must be 1–768000 Hz.');
    liveRates[side]=hz;
    el('rate-'+sides[side]).value=hz;
    displaySweep(el('sweep-'+sides[side]),hz);
    const path=assignments[side].sample;
    const sample=library.get(path);
    if(sample)previews[side].assign({path,pcm:sample.pcm,sourceRate:sample.rate,rate:hz});
    onLiveRate(side,hz);
  }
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
      const select=el('sample-'+side);
      select.replaceChildren(...[...library.keys()].map(path=>new Option(path.split('/').pop(),path)));
      select.value=assignments[i].sample;
      const rate=liveRates[i]??assignments[i].rate;
      const data=library.get(select.value);
      if(data)previews[i].assign({path:select.value,pcm:data.pcm,sourceRate:data.rate,rate});
    }
    for(const path of library.keys())registerFile(path,()=>{
      el('dac-tab').click();el('sample-info').textContent=path+' · '+library.get(path).rate+' Hz';
    });
  }
  const ready=db.then(conn=>new Promise((resolve,reject)=>{
    const read=conn.transaction('project').objectStore('project').get('dac');
    read.onsuccess=()=>resolve(read.result);read.onerror=()=>reject(read.error);
  })).then(async state=>{
    ({library,assignments}=await prepareSamples(state?.files??[],state?.assignments));
    render();
  }).catch(error=>{render();el('sample-info').textContent=error.message;});
  let queue=ready;
  function edit(fn){
    queue=queue.then(fn).catch(error=>{render();el('sample-info').textContent=error.message;});
  }
  for(const [i,side] of sides.entries()){
    const select=el('sample-'+side),rate=el('rate-'+side);
    const original=el('original-'+side),ratio=el('ratio-'+side);
    previews[i].observeVoice(voice=>{
      const multiple=voice.rate/voice.sourceRate;
      ratio.textContent=Number(multiple.toPrecision(4))+'×';
      original.disabled=false;
      original.title='Restore '+voice.sourceRate+' Hz · '+voice.path.split('/').pop();
      if(document.activeElement!==rate)rate.value=voice.rate;
      displaySweep(el('sweep-'+side),voice.rate);
    });
    original.onclick=()=>{
      const hz=previews[i].sourceRate;
      setRate(i,hz);
      change(select.value,hz);
    };
    function change(sample,hz){
      edit(async()=>{
        if(!Number.isInteger(hz)||hz<1||hz>768000)throw Error('Rate must be 1–768000 Hz.');
        const state=snapshot();state.assignments[i]={sample,rate:hz};
        await store(state);assignments=state.assignments;render();
      });
    }
    select.onchange=()=>{liveRates[i]=null;change(select.value,library.get(select.value)?.rate??8000);select.blur();};
    const sweep=el('sweep-'+side);
    function liveRate(){
      if(!rate.validity.valid||!rate.value)return;
      setRate(i,rate.valueAsNumber);
    }
    rate.oninput=liveRate;
    rate.onchange=()=>change(select.value,rate.valueAsNumber);
    sweep.oninput=()=>{
      rate.value=Math.round(maxDacRate**(sweep.valueAsNumber/1000));
      liveRate();
    };
    sweep.onchange=()=>change(select.value,liveRates[i]);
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
  return {setRate,idle:()=>queue,snapshot,store,files,
    voice(side,path=assignments[side].sample){
      path=resolvePath(path);
      const data=library.get(path);
      if(!data)throw Error('Unknown DAC sample: '+path);
      const rate=assignments[side].rate;
      return {path,pcm:data.pcm,sourceRate:data.rate,rate:liveRates[side]??(path===assignments[side].sample?rate:data.rate)};
    }
  };
}
