// SPDX-License-Identifier: BSD-3-Clause
import {createNsfDriver} from './driver.js';
const continuous=new WeakMap();
let cpu;
export async function prepareNsf(raw,track,seconds,fadeSeconds,banked=false){
  cpu ??= fetch(new URL('./driver.wasm',import.meta.url)).then(async response=>{
    if(!response.ok)throw Error('NSF CPU could not load: HTTP '+response.status);
    return WebAssembly.compile(await response.arrayBuffer());
  }).catch(error=>{cpu=null;throw error;});
  const module=await cpu, bytes=new Uint8Array(raw);
  const worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
  let timeout;
  try{
    const result=await new Promise((resolve,reject)=>{
      timeout=setTimeout(()=>reject(Error('NSF driver exceeded the capture time limit')),30000);
      worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data);
      worker.onerror=event=>reject(Error(event.message));
      worker.postMessage({module,bytes,track,banked,seconds:seconds??5,fadeSeconds:seconds != null ? fadeSeconds : 0});
    });
    if(seconds == null){
      continuous.set(result.buffer,()=>createNsfDriver(module,bytes,track,banked));
      result.sourceHeader={format:'NSF',track,untimed:true,analysisPreviewSeconds:5};
    }
    return result;
  }finally{clearTimeout(timeout);worker.terminate();}
}
export function useContinuousNsf(parser,buffer){
  const factory=continuous.get(buffer);
  if(!factory)return parser;
  const reset=parser.reset.bind(parser);
  let next,events,index;
  parser.header={...parser.header,totalSamples:0};
  parser.reset=()=>{reset();next=factory();events=[];index=0;};
  parser.step=()=>{if(index===events.length){events=next();index=0;}return events[index++];};
  parser.reset();return parser;
}
