// SPDX-License-Identifier: BSD-3-Clause
import { Voice } from './voice.js';
import { createRegisterTimedProcessor } from '../js/register_timed_processor.js';
import { speechPlanTools } from './timed-plan.js';
class SpeechProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.voice = new Voice();
    this.clock = 0;
    this.value = this.previous = this.gain = 0;
    this.sequence=0;
    this.timeline=createRegisterTimedProcessor({
      nowFrame:()=>currentFrame, sampleRate, defaultOwner:'mea8000', checkAvailable:()=>{},
      commandFor:entry=>({type:'speech',...entry}),
      applyCommand:(command,owner)=>this.applyTimed(command,owner),
      release:(name,context)=>{
        const gate=this.gateOwner;
        if (!gate || (name!==undefined && name!==gate.patternName) ||
            (context?.owner!==undefined && context.owner!==gate.owner) ||
            (context?.session!==undefined && context.session!==gate.session)) return false;
        this.applyTimed({action:'release'});
        return true;
      },
      reportError:error=>this.port.postMessage({timedError:error.message}),
    },speechPlanTools());
    this.port.onmessage = ({data,ports}) => {
      if (data.timedRequest) {
        const reply=ports[0];
        try { reply.postMessage({value:this.timeline.request(data.timedRequest)}); }
        catch(error) { reply.postMessage({error:error.message}); }
        finally { reply.close(); }
        return;
      }
      if (data.frames) {
        this.voice.setFrames(data.frames);
        this.sequence=data.sequence;
        this.reported=undefined;
      }
      if (data.pitch !== undefined) {
        this.voice.start(data.pitch);
        this.held=true;
        this.gateOwner=undefined;
      }
      if (data.stop) this.stop(data.immediate);
    };
  }
  stop(immediate) {
    this.held=false;
    this.gateOwner=undefined;
    if (immediate) {
      this.gain=this.value=this.previous=0;
      this.voice.active=false;
    }
  }
  applyTimed({action,preset},owner) {
    if (action==='start' || (action==='frames' && this.held)) {
      this.voice.setFrames(preset.frames);
      this.reported=undefined;
    }
    if (action==='start') {
      this.voice.start(preset.pitch);
      this.held=true;
      this.gateOwner=owner;
    }
    if (action==='release' || action==='cut') this.stop(action==='cut');
    this.port.postMessage({sequence:this.sequence,timedState:{action,preset,held:!!this.held}});
  }
  process(inputs, outputs) {
    this.timeline.render(outputs[0][0].length,(offset,count)=>this.renderSamples(outputs[0][0],offset,count));
    const index = this.voice.active ? this.voice.index : -1;
    if (index !== this.reported) {
      this.reported = index;
      this.port.postMessage({sequence:this.sequence,index});
    }
    return true;
  }
  renderSamples(output,offset,count) {
    for (let i=offset;i<offset+count;i++) {
      this.clock += 8000/sampleRate;
      if (this.clock >= 1) {
        this.clock -= 1;
        this.previous = this.value;
        this.value = this.voice.sample();
      }
      this.gain = Math.max(0,Math.min(1,this.gain + (this.held ? 1 : -1)/(0.006*sampleRate)));
      if (!this.gain && !this.held) this.voice.active = false;
      output[i] = (this.previous + (this.value-this.previous)*this.clock)*this.gain;
    }
  }
}
registerProcessor('mea-voice',SpeechProcessor);
