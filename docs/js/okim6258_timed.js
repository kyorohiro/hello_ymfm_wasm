// SPDX-License-Identifier: BSD-3-Clause
import {copyOpnOperationProgram,recordOpnOperations,ym2612OperationOffsetSeconds} from './ym2612_operations.js';
import {attachYm2612TimedClient} from './ym2612_timed_client.js';
import {createOki6258Client} from './playground_okim6258.js';

const profile={chip:'okim6258',arity:{play:[0,0],stop:[0,0]}};
export const buildSampleOperations=(callback,options={})=>recordOpnOperations(callback,options,profile);
export const sampleTiming={
  protocol:'oki6258Timed',errorType:'oki6258-timed-error',
  build:buildSampleOperations,
  validateOperations:plan=>copyOpnOperationProgram(plan,profile),
  commandForOperation:({method,args})=>({method,args}),
  createResetState:()=>({}),
  compile:plan=>plan.operations.map(op=>({method:op.method,offsetSeconds:ym2612OperationOffsetSeconds(op,plan.referenceSampleRate)})),
  createSnapshot:(state,config)=>({...state,...config}),
  validateSnapshot(snapshot,{instanceId}){
    if(!snapshot?.instanceId || (instanceId!==undefined && instanceId!==snapshot.instanceId) ||
      !Number.isSafeInteger(snapshot.frame) || !Number.isFinite(snapshot.clock) ||
      typeof snapshot.playing!=='boolean') throw Error('Invalid MSM6258 snapshot');
    return {...snapshot};
  },
};

export function createTimedSampleClient(port,options={}){
  return attachYm2612TimedClient(createOki6258Client(port,options),options,port,sampleTiming);
}
