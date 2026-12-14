// SPDX-License-Identifier: BSD-3-Clause
import {copyOpnOperationProgram,recordOpnOperations,ym2612OperationOffsetSeconds} from './ym2612_operations.js';
import {attachYm2612TimedClient} from './ym2612_timed_client.js';
import {createYm2151Client,createYm2151RegisterClient} from './playground_ym2151.js';

const profile={chip:'ym2151',arity:{
  writeRegister:[2,2],setOperator:[3,3],setAlgo:[2,3],setPan:[3,3],setNote:[2,2],
  setPitch:[2,3],setFrequency:[2,2],noteOn:[2,3],keyOn:[1,2],keyOff:[1,1],setNoise:[1,2],
}};
const resetState=()=>({registers:Array(256).fill(0)});
function validateState({registers}){
  if(!(Array.isArray(registers) || registers instanceof Uint8Array) || registers.length!==256 ||
    !Array.from(registers).every(v=>Number.isInteger(v) && v>=0 && v<=255)) throw Error('Invalid YM2151 registers');
  return {registers:Array.from(registers)};
}
export function buildOpmOperations(callback,options={},masks){
  const plan=recordOpnOperations(callback,options,profile);
  if(masks) for(const {method,args} of plan.operations){
    if((method==='keyOn' && args.length===1) || (method==='noteOn' && args.length===2))
      args.push(masks[args[0]]??15);
  }
  return plan;
}
function createResolver({clock}){
  let writes;
  const chip=createYm2151RegisterClient((_method,[register,value])=>writes.push({register,value}),{clock});
  return {resolve({method,args},state){
    chip._adoptState({registers:state.registers});
    writes=[];
    if(method==='noteOn'){
      chip.setNote(args[0],args[1]);
      chip.keyOn(args[0],args[2]);
    }else chip[method](...args);
    return {writes,state:chip._getState()};
  }};
}
function validateOperations(program,config){
  const plan=copyOpnOperationProgram(program,profile);
  if(config.validateArguments!==false) compile(plan,resetState(),config);
  return plan;
}
function compile(plan,state,config){
  const resolver=createResolver(config);
  return plan.operations.flatMap((op,operationIndex)=>{
    const result=resolver.resolve(op,state);
    state=result.state;
    const offsetSeconds=ym2612OperationOffsetSeconds(op,plan.referenceSampleRate);
    return result.writes.map((write,writeIndex)=>({...write,offsetSeconds,operationIndex,writeIndex}));
  });
}
function validateSnapshot(snapshot,expected){
  if(snapshot?.format!=='tetorica-ym2151-state' || snapshot.version!==1 ||
    typeof snapshot.instanceId!=='string' || !snapshot.instanceId ||
    (expected.instanceId!==undefined && snapshot.instanceId!==expected.instanceId) ||
    !Number.isFinite(snapshot.clock) || snapshot.clock<=0 || (expected.clock!==undefined && snapshot.clock!==expected.clock) ||
    !Number.isSafeInteger(snapshot.frame) || snapshot.frame<0 || !Number.isFinite(snapshot.sampleRate) || snapshot.sampleRate<=0)
    throw Error('Incompatible YM2151 snapshot');
  return {...snapshot,...validateState(snapshot)};
}
export const opmTiming={
  protocol:'opmTimed',errorType:'opm-timed-error',createResolver,validateOperations,compile,validateState,
  build:(callback,options)=>buildOpmOperations(callback,options),createResetState:resetState,validateSnapshot,
  createSnapshot(state,{instanceId,clock,frame,sampleRate}){
    return validateSnapshot({format:'tetorica-ym2151-state',version:1,instanceId,clock,frame,sampleRate,...state},{});
  },
};

export function createTimedOpmClient(port,options){
  const client=createYm2151Client(port,options);
  return attachYm2612TimedClient(client,options,port,opmTiming);
}
