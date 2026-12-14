// SPDX-License-Identifier: BSD-3-Clause
import {Ym2151Processor} from './playground_ym2151_worklet.js';
import {createYm2612TimedProcessor} from './ym2612_timed_processor.js';
import {opmTiming} from './ym2151_timed.js';

const instancePrefix='opm:'+Math.random().toString(36).slice(2);
let nextInstance=0;
export class TimedOpmProcessor extends Ym2151Processor {
  constructor(options){
    super({...options,processorOptions:{...options.processorOptions,releasePatternNotes:true}});
    const instanceId=instancePrefix+':'+(++nextInstance);
    this.timed=createYm2612TimedProcessor({...opmTiming,performance:this.performance,
      getState:()=>({registers:this.registers}),getConfig:()=>({clock:this.clock,instanceId}),
      nowFrame:this.performance.nowFrame,sampleRate,
      dispatch:({register,value},port,_frame,metadata)=>this.performance.applyImmediate(
        {method:'writeRegister',args:[register,value]},port,{...metadata,preserveOwner:register!==8}),
    });
  }
  receive(data,port=this.port){
    if(this.timed.receive(data,port)) return;
    if(data?.method==='stopVoices' || data?.method==='reset' ||
      (data?.type==='performance-stop' && data.session>=this.performance.getStats().latestSession)) this.timed.clear();
    super.receive(data,port);
  }
  apply(command,port,frame,metadata){
    if(command.method==='applyTimedOperation') return this.timed.apply(command.operation,port,frame,metadata);
    super.apply(command,port,frame,metadata);
  }
  dispose(){this.timed.clear();super.dispose();}
}
registerProcessor('tetorica-timed-opm',TimedOpmProcessor);
