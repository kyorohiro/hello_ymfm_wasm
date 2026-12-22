// SPDX-License-Identifier: BSD-3-Clause
// The worker keeps Stop responsive even while a user script is busy.
import {attachRegisterTimedClient} from '../js/register_timed_client.js';
import {createSequenceApi} from './sequencer/code-api.js';
import {planTools} from './timed-plan.js';
import {createPlaygroundCodeRuntime} from '../js/playground_code_runtime.js';

const facade = (chip,methods) => Object.fromEntries(methods.map(method => [method,
  (...args) => postMessage({chip,method,args})]));
const opm = facade('opm',['writeRegister','setOperator','setAlgo','setPan','setNote','setPitch','setFrequency','noteOn','keyOn','keyOff','setNoise']);
const oki = facade('oki',['write','play','stop','setVoiceMuted']);
let voiceState;
opm.loadVoice=(channel,path,index=0)=>{
  const preset=voiceState.presets[path];
  const mask=preset?.channel!==undefined && index===0 ? voiceState.masks[preset.channel] : preset?.masks?.[index];
  if(!Number.isInteger(channel)||channel<0||channel>7||!Number.isInteger(index)||!Number.isInteger(mask))
    throw Error('Unknown FM channel, preset or voice index: '+path+' ['+index+']');
  voiceState.masks[channel]=mask;
  postMessage({chip:'opm',method:'loadVoice',args:[channel,path,index]});
};
const pending=new Map();
let sequence=0, evaluation=0, scheduled=false;
for(const [chip,api] of [['ym2151',opm],['msm6295',oki]]){
  attachRegisterTimedClient(api,payload=>new Promise((resolve,reject)=>{
    const seq=++sequence;
    pending.set(seq,{resolve,reject});
    postMessage({chip,timedRequest:seq,payload});
    if(payload.action==='stage' && payload.method==='schedule')scheduled=true;
  }),planTools(chip,ch=>voiceState.masks[ch]));
}
const send = sequenceAction => postMessage({sequenceAction});
function request(action) {
  return new Promise((resolve,reject)=>{
    const id = ++sequence;
    pending.set(id,{resolve,reject});
    send({...action,request:id});
  });
}
let finishOnEnd = false;
const player = createSequenceApi({
  read:(path,kind)=>request({action:'read',path,kind}),
  prepare:bank=>request({action:'prepare',bank}),
  leadMs:at=>request({action:'leadMs',at}),
  write:(writes,commands,ticket,loops,retries,at,tiedLead,groupStop,oneShot,okiIdleGap,requests5,passTiming5)=>send({action:'write',writes,commands,ticket,loops,retries,at,tiedLead,groupStop,oneShot,okiIdleGap,requests5,passTiming5}),
  pause:paused=>send({action:'pause',paused}),
  effect5:effect5=>send({action:'effect5',effect5}),
  finishFm:at=>send({action:'finishFm',at}),
  stop(at){
    send({action:'stop',at});
    if (finishOnEnd) setTimeout(()=>{if(finishOnEnd && !player.active)postMessage({done:true});},0);
  },
  error:error=>postMessage({error:error.message})
});
globalThis.cps1 = {sequence:player.sequence};
const runtime=createPlaygroundCodeRuntime({
  onLog:line=>console.log(line),
  ensureReady:()=>{}, now:()=>performance.now()/1000,
  supportedSoundChips:['ym2151','msm6295'],useSoundChip:name=>name==='ym2151'?opm:oki,
  prepareSource:source=>'const opm=await useSoundChip("ym2151"), oki=await useSoundChip("msm6295");\n'+source,
  guardExecution:false,
  onState:({status})=>{if(status.startsWith('Loop error'))postMessage({status});},
});
onmessage=async ({data})=>{
  if(data.okiReport) return player.reportOki(data.okiReport.ticket,data.okiReport.busy,data.okiReport.local);
  if(data.timedReply || data.sequenceReply){
    const seq=data.sequenceReply ?? data.timedReply.seq,call=pending.get(seq);
    if(call){pending.delete(seq);if(data.failure)call.reject(Error(data.failure));else call.resolve(data.value);}
    return;
  }
  voiceState=data.voiceState;
  const {source,path,apply}=data;
  const revision=++evaluation;
  finishOnEnd=false;
  scheduled=false;
  try{
    const state=await runtime[apply?'apply':'run'](source,{path});
    if(revision!==evaluation)return;
    finishOnEnd=player.active && !state.loopNames.length && !scheduled;
    postMessage(finishOnEnd?{status:'Sequence active'}:state.loopNames.length?{status:state.status}:scheduled?{status:'Scheduled'}:{done:true});
  }catch(error){if(revision===evaluation)postMessage(apply?{status:error.message}:{error:error.message});}
};
