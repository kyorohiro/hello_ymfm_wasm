// SPDX-License-Identifier: BSD-3-Clause
import {T6W28} from './t6w28.js';
import {DacStream} from './dac.js';
class PocketProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chip=new T6W28(sampleRate);
    this.registersDirty=false;
    this.nextRegisterFrame=0;
    this.dacs=[new DacStream(sampleRate),new DacStream(sampleRate)];
    this.port.onmessage=({data})=>{
      if(data.type==='mute-voices')this.chip.mutedVoices=data.mask;
      else if(data.type==='vgm-range')this.range=data.range;
      else if(data.type==='start-vgm'){
        this.range=data.range;
        this.track=data.track;
        this.trackId=data.id;
        this.frame=0;this.cursor=0;this.nextReport=0;
        this.chip=new T6W28(sampleRate,this.chip.mutedVoices);
        if(this.range)this.gotoRangeStart();
        this.playing=true;
      }else if(data.type==='seek-vgm'){
        this.track=data.track??this.track;this.trackId=data.id;
        this.frame=Math.ceil(data.tick*sampleRate/44100);
        this.cursor=data.cursor;this.nextReport=0;
        this.chip=new T6W28(sampleRate,this.chip.mutedVoices);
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
      }else if (data.type==='pcm') this.dacs[data.side].start(data.samples,data.rate,data.id);
      else if(data.type==='stop-pcm'){
        const dac=this.dacs[data.side];
        if(dac.id===data.id){
          dac.samples=null;
          this.port.postMessage({side:data.side,finished:data.id});
        }
      }else if(Array.isArray(data)){
        this.chip.write(...data);
        this.registersDirty=true;
      }
    };
  }
  gotoRangeStart(){
    const {tick,cursor,regs,latch}=this.range.start;
    this.frame=Math.ceil(tick*sampleRate/44100);
    this.cursor=cursor;
    regs.forEach((bank,i)=>this.chip.reg[i].set(bank));
    this.chip.latch[0]=latch[0];this.chip.latch[1]=latch[1];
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
    this.playing=false;
  }
  renderTrack(left,right){
    const {events,ticks}=this.track;
    const startFrame=this.range?Math.ceil(this.range.start.tick*sampleRate/44100):0;
    const boundary=this.range?Math.max(startFrame+1,Math.ceil(this.range.end*sampleRate/44100)):Infinity;
    let offset=0;
    while(offset<left.length){
      if(this.range&&(this.frame<startFrame||this.frame>=boundary))this.gotoRangeStart();
      const exhausted=this.cursor>=events.length;
      const tick=exhausted?ticks:events[this.cursor];
      const at=Math.min(boundary,Math.ceil(tick*sampleRate/44100));
      const count=Math.min(left.length-offset,Math.max(0,at-this.frame));
      this.chip.render(left,right,offset,offset+count);
      this.frame+=count;offset+=count;
      if(this.frame<at)break;
      if(this.frame===boundary)continue;
      if(exhausted){
        this.freeze('Ended');
        break;
      }
      const value=events[this.cursor+1];
      this.chip.write(value>>8,value&255);
      this.cursor+=2;
    }
    if(this.playing&&currentFrame>=this.nextReport){
      this.report('Playing');this.nextReport=currentFrame+sampleRate/15;
    }
  }
  process(_,outputs) {
    if(this.playing)this.renderTrack(...outputs[0]);
    else{
      this.chip.render(outputs[0][0],outputs[0][1]);
      if(this.registersDirty&&currentFrame>=this.nextRegisterFrame){
        this.port.postMessage({type:'registers',regs:this.chip.reg});
        this.registersDirty=false;
        this.nextRegisterFrame=currentFrame+sampleRate/15;
      }
    }
    for(let side=0; side<2; side++){
      const finished=this.dacs[side].mix(outputs[1][side]);
      if(finished!==undefined)this.port.postMessage({side,finished});
    }
    return true;
  }
}
registerProcessor('tetorica-t6w28',PocketProcessor);
