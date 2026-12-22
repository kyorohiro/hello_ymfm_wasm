// SPDX-License-Identifier: BSD-3-Clause
import {updateMs5} from './sequencer/timer5.js';
import {FmEffects5} from './sequencer/fm-effects5.js';
import {Ym2151Processor} from '../js/playground_ym2151_worklet.js';
import {SequenceQueue,createChipTimeline} from './timed-audio.js';

class Cps1FmProcessor extends Ym2151Processor {
  constructor(options){
    super(options);
    this.sequence=new SequenceQueue();
    this.fx=new FmEffects5();
    this.fxWrite=(register,value)=>super.apply({method:'writeRegister',args:[register,value]},this.port);
    this.lfoFrames=0;
    this.fmFrame=0;
    this.deferred=[];
    this.released=0;
    this.applyBatch=batch=>{
      if(batch.fmEffect5)return this.triggerFm(batch.fmEffect5);
      this.batchFrame=this.fmFrame;
      super.receive(batch,this.port);
    };
    this.gates=new Map();
    this.mutes=[];
    this.updates=[];
    this.timeline=createChipTimeline('ym2151',(r,v,owner)=>{
      this.scheduledWrite(r,v);
      if(r===8 && (v&120))this.gates.set(v&7,owner);
    },(name,scope)=>{
      for(const [ch,gate] of this.gates){
        if((name===undefined||gate.patternName===name)&&(!scope?.owner||gate.owner===scope.owner))this.scheduledWrite(8,ch);
      }
    },{postMessage:message=>this.remote?.postMessage(message)});
  }
  triggerFm({song,ticket,target,record,directId,retired}){
    if(record)return this.fx.peers.direct(record,directId);
    if(retired!==undefined)return this.fx.peers.retire(retired);
    if(target!==undefined){
      this.fx.peers.slots[target-1]=null;
      return;
    }
    this.fxTicket=ticket;
    if(song){
      this.fx.load(song,this.fxWrite);
      this.deferred=this.deferred.filter(e=>!this.fx.tracks[e.glide??e.release]);
      if(!this.deferred.some(e=>e.fx)){
        this.fxAt=this.fmFrame;
        this.stepFm();
      }else this.reportFm();
    }else{
      this.fx.peers.slots=[];
      this.deferred=this.deferred.filter(e=>!e.fx);
      for(let ch=0;ch<8;ch++)this.fx.stop(ch,this.fxWrite);
      this.reportFm();
    }
  }
  reportFm(){
    const fmEffects5=this.fx.tracks.flatMap((t,ch)=>t?[{channel:ch+1,priority:t.priority,pc:t.pc}]:[]);
    this.remote?.postMessage({fmEffects5,ticket:this.fxTicket});
  }
  stepFm(){
    if(this.fx.advance(this.fxWrite))this.reportFm();
    if(this.fx.tracks.some(Boolean) || this.fx.peers.slots.some(t=>t?.events)){
      this.fxAt+=sampleRate*updateMs5/1000;
      this.deferred.push({at:Math.round(this.fxAt),fx:true,batch:[{method:'stepFm5'}]});
      this.deferred.sort((a,b)=>a.at-b.at);
    }
  }
  scheduledWrite(r,v){
    this.apply({method:'writeRegister',args:[r,r>=32&&r<40&&this.mutes[r-32]?v&63:v]},this.port);
    this.updates.push([r,v]);
  }
  renderFrames(left,right,start,length){
    let generated=0;
    const end=this.fmFrame+length;
    while(this.deferred.length && this.deferred[0].at<end){
      const {at,batch,origin}=this.deferred.shift();
      const count=at-this.fmFrame;
      if(count)generated+=this.renderPulse(left,right,start,count);
      start+=count;
      this.fmFrame=at;
      this.batchFrame=origin;
      for(const command of batch)this.apply(command,this.port);
    }
    const remaining=end-this.fmFrame;
    this.fmFrame=end;
    return generated+this.renderPulse(left,right,start,remaining);
  }
  renderPulse(left,right,start,length){
    if(!this.lfoFrames)return super.renderFrames(left,right,start,length);
    const held=Math.min(length,this.lfoFrames);
    const frames=super.renderFrames(left,right,start,held);
    this.lfoFrames-=held;
    if(!this.lfoFrames)super.apply({method:'writeRegister',args:[1,0]},this.port);
    return frames+(held<length?super.renderFrames(left,right,start+held,length-held):0);
  }
  apply(data,...args){
    if(data.method==='stepFm5')return this.stepFm();
    if(data.method==='writeRegister' && !this.fx.accept(data.args[0],data.args[1],data.owner5,data.patch5))return;
    if(data.method==='deferFm'){
      const at=this.fmFrame+Math.round(sampleRate*data.clocks/3579545);
      this.deferred.push({at,batch:data.batch,origin:this.batchFrame});
      this.deferred.sort((a,b)=>a.at-b.at);
      return;
    }
    if(['reset','allNotesOff','stopVoices','dispose'].includes(data.method)){
      this.fx=new FmEffects5();
      this.deferred.length=0;
      this.released=0;
    }
    // Keep bit 1 asserted while YMFM advances, including timer service.
    if(data.lfoClocks){
      this.lfoFrames=Math.max(1,Math.round(sampleRate*data.lfoClocks/3579545));
      return;
    }
    if(data.method==='reset' || (data.method==='writeRegister' && data.args[0]===1))this.lfoFrames=0;
    if(data.method==='writeRegister' && data.args[0]>=40 && data.args[0]<48 && !data.glideStep){
      const ch=data.args[0]-40;
      // A manual pitch write while paused replaces the remaining ramp.
      if(this.deferred.length)this.deferred=this.deferred.filter(e=>e.glide!==ch);
      if(data.glide){
        data.glide.forEach(([kc,kf,release],i)=>{
          const at=this.batchFrame+Math.round(sampleRate*(i+1)*16/1000);
          this.deferred.push({at,glide:ch,batch:[
            ...(release?[{method:'writeRegister',args:[8,ch]}]:[]),
            {method:'writeRegister',args:[40+ch,kc],glideStep:true},
            {method:'writeRegister',args:[48+ch,kf],glideStep:true}
          ]});
        });
        this.deferred.sort((a,b)=>a.at-b.at);
      }
    }
    if(data.method==='writeRegister' && data.args[0]===8){
      const value=data.args[1],ch=value&7,bit=1<<ch;
      this.gates.delete(ch);
      // renderFrames excludes its end frame, so an on-time score write
      // cancels the fallback before it fires. A new attack supersedes it too.
      const pending=this.deferred.findIndex(event=>event.release===ch);
      if(pending>=0)this.deferred.splice(pending,1);
      const late=this.released&bit;
      this.released&=~bit;
      if(data.fallback)this.released|=bit;
      else if(late && !(value&120))return; // already emitted the first Key Off
      if(data.gateMs){
        const at=Math.max(this.fmFrame,this.batchFrame+Math.round(sampleRate*data.gateMs/1000));
        this.deferred.push({at,release:ch,batch:[{method:'writeRegister',args:[8,ch],fallback:true}]});
        this.deferred.sort((a,b)=>a.at-b.at);
      }
    }
    super.apply(data,...args);
  }
  receive(data,port){
    if(this.sequence.receive(data,this.auditionPaused,this.applyBatch))return;
    if(data.fmEffect5)return this.triggerFm(data.fmEffect5);
    if ('auditionPaused' in data) {this.auditionPaused=data.auditionPaused;return;}
    if(data.fmMutes){this.mutes=data.fmMutes;return;}
    if(!this.timeline.receive(data,port))super.receive(data,port);
  }
  process(inputs,outputs){
    if(this.dead)return false;
    if(this.auditionPaused)return true;
    const [left,right]=outputs[0];
    this.timeline.render(left.length,(offset,n)=>{
      if(!this.sequence.pending.length)return this.renderFrames(left,right,offset,n);
      this.sequence.render(offset,n,this.applyBatch,
        (start,count)=>this.renderFrames(left,right,start,count));
    });
    if(this.updates.length){this.remote?.postMessage({timedWrites:this.updates});this.updates.length=0;}
    return true;
  }
}
registerProcessor('cps1-fm',Cps1FmProcessor);
