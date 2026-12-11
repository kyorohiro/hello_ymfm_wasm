// SPDX-License-Identifier: BSD-3-Clause
import {createPlaygroundCodeRuntime} from '../js/playground_code_runtime.js';

function facade(chip, methods) {
  return Object.fromEntries(methods.map(method => [method,(...args) => postMessage({chip,method,args})]));
}
const chips = {
  ym2151:facade('ym2151',['writeRegister','setOperator','setAlgo','setPan','setNote','setPitch','setFrequency','noteOn','keyOn','keyOff','setNoise']),
  okim6258:facade('okim6258',['play','stop','setDivider','setPan']),
};
const runtime = createPlaygroundCodeRuntime({
  ensureReady:()=>{}, now:()=>performance.now()/1000,
  supportedSoundChips:Object.keys(chips), useSoundChip:name=>chips[name],
  prepareSource:source=>'const opm=await useSoundChip("ym2151"), adpcm=await useSoundChip("okim6258");\n'+source,
  guardExecution:false, onState:({status})=>{if(status.startsWith('Loop error')) postMessage({status});},
});
let revision = 0;
onmessage = async ({data}) => {
  const current = ++revision;
  try {
    const result = await runtime[data.apply?'apply':'run'](data.source,{path:'/index.js'});
    if (revision === current) postMessage(result.loopNames.length ? {status:result.status} : {done:true});
  } catch (error) { if (revision === current) postMessage(data.apply ? {status:error.message} : {error:error.message}); }
};
