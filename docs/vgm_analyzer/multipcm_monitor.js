// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {createMultipcmPlayback} from './multipcm_playback.js';
import {mountPcmVoicePanel} from './k053260_monitor.js';
import {drawInstrumentWave} from './pcm_instrument_samples.js';

export function createMultipcmCursor(buffer,index=0,hit){
  let core,frame,slot,reg,revision=0;
  function advance(time){
    if(hit)return;
    const until=Math.floor(time*core.sampleRate()/44100);
    core.inspection.advance(until-frame);
    frame=until;
  }
  const cursor=createPcmMonitorCursor(buffer,header=>{
    core=createMultipcmPlayback(header.multipcmClock&0x3fffffff);
    frame=slot=reg=0;
    revision++;
  },(event,time)=>{
    if(event.chipIndex!==index || !event.type.startsWith('multipcm-'))return;
    advance(time);
    const target=core.multipcmTarget;
    if(event.type==='multipcm-rom-data'){
      target.loadSampleMemory(event.data,event.offset,event.memorySize);
      hit?.rom(event);
      revision++;
    }else if(event.type==='multipcm-bank'){
      target.setBank(event.mask,event.page);
      revision++;
    }else{
      const {register,value}=event;
      target.writeRegister(register,value);
      if(register>=0x10 && register<=0x12)revision++;
      if(register===1)slot=value&31;
      if(register===2)reg=value;
      if(hit && register===0 && (slot&7)!==7 && reg===4 && (value&128))
        hit.note(core.inspection,slot-(slot>>3),time);
    }
  },advance);
  return {seek:cursor.seek,get state(){return core.inspection;},get revision(){return revision;}};
}

export function mountMultipcmMonitor(root,buffer,index){
  const cursor=createMultipcmCursor(buffer,index);
  const labels=['Sample','ROM start','Frames / loop','Playback rate','TL / pan','Envelope','Position'];
  return mountPcmVoicePanel(root,'MultiPCM',28,cursor,labels,
    ch=>cursor.state.active(ch),(ch,canvas,view)=>{
      const v=cursor.state.settings(ch);
      const key=[cursor.revision,v.start,v.length,v.bits].join('/');
      canvas.hidden=!v.length;
      if(v.length && key!==view.waveKey){
        view.waveKey=key;
        drawInstrumentWave(canvas,{pcm:Int16Array.from({length:v.length},(_,i)=>cursor.state.decode(ch,i))});
      }
      if(!v.length)return labels.map(()=>'—');
      return ['#'+v.id+' · '+v.bits+' bit','0x'+v.start.toString(16).toUpperCase(),
        v.length+' / '+v.loop,v.rate.toFixed(1)+' Hz',v.level+' / '+v.pan,
        ['Off','Attack','Decay 1','Decay 2','Release'][v.stage],v.position];
    },['Sample','Playback rate','TL / pan','Envelope']);
}
