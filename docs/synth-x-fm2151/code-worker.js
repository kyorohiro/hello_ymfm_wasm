// SPDX-License-Identifier: BSD-3-Clause
import {createPlaygroundCodeRuntime} from '../js/playground_code_runtime.js';

function facade(chip, methods) {
  return Object.fromEntries(methods.map(method => [method,(...args) => postMessage({chip,method,args})]));
}
const chips = {
  ay8910:facade('ay8910',['noteOn','keyOff']),
  ym2151:facade('ym2151',['writeRegister','setOperator','setAlgo','setPan','setNote','setPitch','setFrequency','noteOn','keyOn','keyOff','setNoise']),
  okim6258:facade('okim6258',['play','stop','setDivider','setPan']),
};
const pending=new Map();
let nextRequest=0;
function loadFile(method,args) {
  const request=++nextRequest;
  return new Promise((resolve,reject)=>{
    pending.set(request,{resolve,reject});
    postMessage({request,method,args});
  });
}
chips.ay8910.loadPreset=(channel,path)=>loadFile('loadPsgPreset',[channel,path]);
chips.ym2151.loadVoice=(channel,path)=>loadFile('loadVoice',[channel,path]);
chips.okim6258.loadSample=path=>loadFile('loadSample',[path]);
const runtime = createPlaygroundCodeRuntime({
  ensureReady:()=>{}, now:()=>performance.now()/1000,
  supportedSoundChips:Object.keys(chips), useSoundChip:name=>chips[name],
  prepareSource:source=>'const opm=await useSoundChip("ym2151"), adpcm=await useSoundChip("okim6258"), psg=await useSoundChip("ay8910");\n{\n'+source+'\n}',
  guardExecution:false, onState:({status})=>{if(status.startsWith('Loop error')) postMessage({status});},
});
let revision = 0;
onmessage = async ({data}) => {
  if (data.reply!==undefined) {
    const call=pending.get(data.reply);
    if (call) {
      pending.delete(data.reply);
      if (data.error) call.reject(Error(data.error)); else call.resolve();
    }
    return;
  }
  const current = ++revision;
  try {
    const result = await runtime[data.apply?'apply':'run'](data.source,{path:data.path ?? '/index.js'});
    if (revision === current) postMessage(result.loopNames.length ? {status:result.status} : {done:true});
  } catch (error) { if (revision === current) postMessage(data.apply ? {status:error.message} : {error:error.message}); }
};
