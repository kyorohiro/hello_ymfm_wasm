// SPDX-License-Identifier: BSD-3-Clause
import {createPlaygroundCodeRuntime} from '../js/playground_code_runtime.js';
import {codeDriver} from './code_driver.js';
import {prepareSavedSequence} from './code_sequence.js';
import {renderSequence} from './sequence_vgm.js';
import {frame,playAt} from './flow_player.js';

export function codeHost({apu,context,fs,monitor,load,loadSong,onState,onLog,onError}){
  let sequenceEnd,closed=false,timer,call=0,when=0;
  const nodes=new Set();
  const write=(r,v)=>{if(!closed)apu.writeGameboyApu(r,v);};
  const driver=codeDriver(write,load,()=>{
    if(timer==null)timer=setTimeout(fill,0);
  },()=>{
    if(sequenceEnd)throw Error('Wait for playSequence to finish.');
    monitor.clear();
  });
  function init(){
    write(22,128);write(20,119);write(21,0x77);
  }
  driver.client.playSequence=async(name,{set}={})=>{
    if(closed)throw Error('Code stopped');
    if(sequenceEnd||driver.playing)throw Error('Release all notes and await the previous sequence first.');
    const {tracks,calls,reads}=prepareSavedSequence(loadSong(name),load(set));
    const buffer=context.createBuffer(2,frame(calls.length-2),44100);
    apu.reset();
    try{
      renderSequence(calls,write,(count,offset)=>{
        const pcm=apu.processFrames(count);
        buffer.copyToChannel(pcm.left,0,offset);
        buffer.copyToChannel(pcm.right,1,offset);
      });
    }finally{apu.reset();init();}
    const node=context.createBufferSource();
    node.buffer=buffer;
    node.connect(context.destination);
    nodes.add(node);
    await new Promise((resolve,reject)=>{
      const display=monitor.start(tracks,calls,reads),last=calls.length-1;
      const start=Math.max(when,context.currentTime);
      let animation,previous=0;
      function update(){
        const sample=Math.round((context.currentTime-start)*buffer.sampleRate);
        if(sample>=0){
          const play=playAt(sample,last);
          if(previous!==play)display(previous=play);
        }
        animation=requestAnimationFrame(update);
      }
      sequenceEnd=error=>{
        cancelAnimationFrame(animation);
        node.onended=null;
        nodes.delete(node);
        node.disconnect();
        sequenceEnd=null;
        if(error)reject(error);
        else resolve();
      };
      node.onended=()=>{display(last);sequenceEnd();};
      try{node.start(start);update();}
      catch(error){sequenceEnd(error);}
    });
  };
  function fill(){
    timer=null;
    if(closed||!driver.playing)return;
    try{
      const now=context.currentTime;
      when=Math.max(when,now);
      while(driver.playing&&when<now+.04){
        driver.step();
        const count=frame(call+1)-frame(call);
        call++;
        const pcm=apu.processFrames(count);
        const buffer=context.createBuffer(2,count,44100);
        buffer.copyToChannel(pcm.left,0);
        buffer.copyToChannel(pcm.right,1);
        const node=context.createBufferSource();
        node.buffer=buffer;
        node.connect(context.destination);
        nodes.add(node);
        node.onended=()=>{nodes.delete(node);node.disconnect();};
        node.start(when);
        when+=buffer.duration;
      }
      timer=setTimeout(fill,10);
    }catch(error){onError(error);}
  }
  function silence(){
    clearTimeout(timer);timer=null;
    for(const node of nodes)node.stop();
    sequenceEnd?.();
    driver.stop();
    for(const node of nodes)node.disconnect();
    nodes.clear();
  }
  const runtime=createPlaygroundCodeRuntime({
    supportedSoundChips:['square-gb'],useSoundChip:()=>driver.client,
    resolveNoteTarget:driver.resolveNoteTarget,readFile:fs.createFileReader(),
    ensureReady(){
      if(closed)throw Error('Code stopped');
      init();
    },
    now:()=>context.currentTime,stopSoundChips:silence,onState,onLog
  });
  return {
    run:source=>runtime.run(source),
    stop(){
      silence();
      closed=true;
      return runtime.stop();
    }
  };
}
