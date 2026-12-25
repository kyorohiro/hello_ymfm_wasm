// SPDX-License-Identifier: BSD-3-Clause
import {readGbsHeader} from '../vgm_analyzer/gbs/driver.js';
import {unzipSync} from '../playground/vendor/fflate.js';

const maxProgram=0x400000+112;
export async function gbsTracks(file){
  if(file.size>16*1024*1024)throw Error('GBS input exceeds 16 MiB');
  const data=new Uint8Array(await file.arrayBuffer());
  let size=0,count=0;
  const entries=/\.zip$/i.test(file.name)?unzipSync(data,{filter(entry){
    if(!/\.gbs$/i.test(entry.name)||entry.name.startsWith('__MACOSX/'))return false;
    if(++count>32||(size+=entry.originalSize)>16*1024*1024||entry.originalSize>maxProgram)throw Error('GBS archive exceeds limits');
    return true;
  }}):{[file.name]:data};
  const tracks=new Map();
  let first;
  for(const [name,bytes] of Object.entries(entries)){
    const header=readGbsHeader(bytes);
    if(bytes.length<=112||bytes.length>maxProgram)throw Error('Invalid GBS size');
    for(let track=1;track<=header.count;track++){
      const path='/gbs/'+name+' #'+String(track).padStart(String(header.count).length,'0');
      if(track===header.first)first??=path;
      tracks.set(path,{bytes,track});
      if(tracks.size>1024)throw Error('GBS archive exceeds 1024 tracks');
    }
  }
  if(!first)throw Error('No .gbs file found');
  return {tracks,first};
}

export function renderGbs({bytes,track},signal){
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    const worker=new Worker(new URL('../vgm_analyzer/gbs/worker.js',import.meta.url),{type:'module'});
    const cancel=()=>finish(signal.reason);
    const timer=setTimeout(()=>finish(Error('GBS capture timed out')),20000);
    function finish(error,data){
      clearTimeout(timer);signal.removeEventListener('abort',cancel);worker.terminate();
      if(error)reject(error);else resolve(new Uint8Array(data));
    }
    signal.addEventListener('abort',cancel,{once:true});
    worker.onerror=e=>finish(Error(e.message||'GBS worker failed'));
    worker.onmessage=({data})=>finish(data.error?Error(data.error):null,data.buffer);
    worker.postMessage({buffer:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),track,seconds:120,fadeSeconds:0});
  });
}
