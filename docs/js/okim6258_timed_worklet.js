// SPDX-License-Identifier: BSD-3-Clause
import {Oki6258Processor} from './playground_okim6258_worklet.js';
import {createYm2612TimedProcessor} from './ym2612_timed_processor.js';
import {sampleTiming} from './okim6258_timed.js';

const prefix='msm6258:'+Math.random().toString(36).slice(2);
let nextInstance=0;
export class TimedSampleProcessor extends Oki6258Processor {
  constructor(options){
    super({...options,processorOptions:{...options.processorOptions,releasePatternNotes:true}});
    const instanceId=prefix+':'+(++nextInstance);
    this.timed=createYm2612TimedProcessor({...sampleTiming,performance:this.performance,
      getState:()=>({playing:this.stream.playing,bytePosition:Math.min(this.stream.bytes.length,Math.floor(this.stream.position/2))}),
      getConfig:()=>({clock:this.stream.clock,instanceId}),nowFrame:this.performance.nowFrame,sampleRate});
  }
  receive(data,port=this.port){
    if(this.timed.receive(data,port)) return;
    if(data?.method==='stopVoices'||data?.method==='reset'||
      (data?.type==='performance-stop' && data.session>=this.performance.getStats().latestSession)) this.timed.clear();
    super.receive(data,port);
  }
  dispose(){this.timed.clear();super.dispose();}
}
registerProcessor('tetorica-timed-msm6258',TimedSampleProcessor);
