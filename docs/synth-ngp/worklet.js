// SPDX-License-Identifier: BSD-3-Clause
import {T6W28} from './t6w28.js';
import {createRegisterTimedProcessor} from '../js/register_timed_processor.js';
import {pocketPlanTools} from './timed.js';
import {DacStream} from './dac.js';
class PocketProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chip=new T6W28(sampleRate);
    this.registersDirty=false;
    this.nextRegisterFrame=0;
    this.dacs=[new DacStream(sampleRate),new DacStream(sampleRate)];
    this.voiceOwners=[Array(4).fill(null),Array(4).fill(null)];
    this.timeline=createRegisterTimedProcessor({
      nowFrame:()=>currentFrame,sampleRate,defaultOwner:'t6w28',checkAvailable:()=>{},
      applyCommand:({port,value},owner)=>this.write(port,value,owner),
      release:(name,context)=>this.releaseTimed(name,context),
      reportError:({message})=>this.port.postMessage({type:'timed-error',error:message})
    },pocketPlanTools());
    this.port.onmessage=({data})=>{
      if(data.type==='timed'){
        const reply={type:'timed-reply',id:data.id};
        try{reply.value=this.timeline.request(data.payload);}catch(error){reply.error=error.message;}
        this.port.postMessage(reply);return;
      }
      if(data.type==='mute-voices')this.chip.mutedVoices=data.mask;
      else if(data.type==='side-mutes')this.chip.sideMutes=data.masks;
      else if(data.type==='vgm-range')this.range=data.range;
      else if(data.type==='start-vgm'){
        this.range=data.range;
        this.track=data.track;
        this.trackId=data.id;
        this.frame=0;this.cursor=0;this.nextReport=0;
        this.resetChip();
        this.playing=true;
      }else if(data.type==='seek-vgm'){
        this.track=data.track??this.track;this.trackId=data.id;
        this.frame=Math.ceil(data.tick*sampleRate/44100);
        this.cursor=data.cursor;this.nextReport=0;
        this.resetChip();
        data.regs.forEach((bank,i)=>this.chip.reg[i].set(bank));
        this.chip.latch=data.latch;
        this.freeze('Paused');
      }else if(data.type==='pause-vgm'&&this.playing)this.freeze('Paused');
      else if(data.type==='resume-vgm'&&this.track&&!this.playing){
        this.trackId=data.id;this.nextReport=0;
        this.savedRegs.forEach((bank,i)=>this.chip.reg[i].set(bank));
        this.chip.latch=[...this.savedLatch];
        this.playing=true;
      }else if(data.type==='clear-vgm'){
        if(this.playing)this.freeze('Stopped');
        this.track=null;this.range=null;
      }else if(data.type==='pcm'){
        this.dacs[data.side].start(data.samples,data.rate,data.id);
        this.port.postMessage({type:'dac-started',side:data.side,id:data.id,time:currentFrame/sampleRate});
      }
      else if(data.type==='pcm-rate'){
        const dac=this.dacs[data.side];
        if(dac.samples && dac.id===data.id){
          dac.setRate(data.rate);
          this.port.postMessage({type:'dac-rate',side:data.side,id:data.id,rate:data.rate,
            position:dac.position,time:currentFrame/sampleRate});
        }
      }else if(data.type==='stop-pcm'){
        const dac=this.dacs[data.side];
        if(dac.id===data.id){
          dac.samples=null;
          this.port.postMessage({side:data.side,finished:data.id});
        }
      }else if(Array.isArray(data)){
        this.write(...data);
      }
    };
  }
  resetChip(){
    this.chip=new T6W28(sampleRate,this.chip.mutedVoices,this.chip.sideMutes);
    this.clearOwners();
  }
  clearOwners(){for(const bank of this.voiceOwners)bank.fill(null);}
  write(port,value,owner=null){
    this.chip.write(port,value);
    const register=this.chip.latch[port];
    if(register&1)this.voiceOwners[port][register>>1]=(value&15)===15?null:owner;
    this.registersDirty=true;
  }
  releaseTimed(name,context){
    let released=false;
    for(let port=0;port<2;port++){
      for(let ch=0;ch<4;ch++){
        const owner=this.voiceOwners[port][ch];
        if(!owner||(name!==undefined&&owner.patternName!==name)||
          (context?.owner!==undefined&&owner.owner!==context.owner)||
          (context?.session!==undefined&&owner.session!==context.session))continue;
        this.chip.reg[port][ch*2+1]=15;
        this.voiceOwners[port][ch]=null;
        released=this.registersDirty=true;
      }
    }
    return released;
  }
  gotoRangeStart(){
    const {tick,cursor,regs,latch}=this.range.start;
    this.frame=Math.min(Math.ceil(tick*sampleRate/44100),Math.ceil(this.track.ticks*sampleRate/44100)-1);
    this.cursor=cursor;
    if(regs){
      this.clearOwners();
      regs.forEach((bank,i)=>this.chip.reg[i].set(bank));
      this.chip.latch=[...latch];
    }
  }
  report(state){
    this.registersDirty=false;
    this.port.postMessage({type:'vgm',id:this.trackId,state,seconds:this.frame/sampleRate,regs:this.chip.reg});
  }
  freeze(state){
    this.report(state);
    this.savedRegs=this.chip.reg.map(bank=>bank.slice());
    this.savedLatch=[...this.chip.latch];
    for(const bank of this.chip.reg)for(const r of [1,3,5,7])bank[r]=15;
    this.clearOwners();
    this.playing=false;
  }
  renderTrack(left,right,offset,end){
    const {events,ticks}=this.track;
    while(offset<end){
      const exhausted=this.cursor>=events.length;
      const tick=exhausted?ticks:events[this.cursor];
      const at=Math.ceil(tick*sampleRate/44100);
      const count=Math.min(end-offset,Math.max(0,at-this.frame));
      this.chip.render(left,right,offset,offset+count);
      this.frame+=count;offset+=count;
      if(this.frame<at)break;
      if(exhausted){
        if(this.range){this.gotoRangeStart();continue;}
        this.freeze('Ended');
        break;
      }
      const value=events[this.cursor+1];
      this.write(value>>8,value&255);
      this.cursor+=2;
    }
    if(this.playing&&currentFrame>=this.nextReport){
      this.report('Playing');this.nextReport=currentFrame+sampleRate/15;
    }
  }
  process(_,outputs) {
    const [left,right]=outputs[0];
    this.timeline.render(left.length,(offset,count)=>{
      if(this.playing)this.renderTrack(left,right,offset,offset+count);
      else this.chip.render(left,right,offset,offset+count);
    });
    if(!this.playing&&this.registersDirty&&currentFrame>=this.nextRegisterFrame){
      this.port.postMessage({type:'registers',regs:this.chip.reg,scheduled:this.voiceOwners.some(bank=>bank.some(Boolean))});
      this.registersDirty=false;
      this.nextRegisterFrame=currentFrame+sampleRate/15;
    }
    for(let side=0; side<2; side++){
      const finished=this.dacs[side].mix(outputs[1][side]);
      if(finished!==undefined)this.port.postMessage({side,finished});
    }
    return true;
  }
}
registerProcessor('tetorica-t6w28',PocketProcessor);
