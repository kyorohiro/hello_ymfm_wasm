// SPDX-License-Identifier: BSD-3-Clause
import {createNsfDriver} from './driver.js';
import {registerContinuousDriver} from '../continuous_driver.js';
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
      registerContinuousDriver(result.buffer,()=>createNsfDriver(module,bytes,track,banked));
      result.sourceHeader={format:'NSF',track,untimed:true,analysisPreviewSeconds:5};
    }
    return result;
  }finally{clearTimeout(timeout);worker.terminate();}
}
