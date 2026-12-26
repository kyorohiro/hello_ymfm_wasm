// SPDX-License-Identifier: BSD-3-Clause
import {createPlaygroundCodeRuntime} from '../js/playground_code_runtime.js';
import {codeDriver} from './code_driver.js';
import {frame} from './flow_player.js';

export function codeHost({apu,context,fs,load,onState,onLog,onError}){
  let closed=false,timer,call=0,when=0;
  const nodes=new Set();
  const write=(r,v)=>{if(!closed)apu.writeGameboyApu(r,v);};
  const driver=codeDriver(write,load,()=>{
    if(timer==null)timer=setTimeout(fill,0);
  });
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
    driver.stop();
    for(const node of nodes){node.stop();node.disconnect();}
    nodes.clear();
  }
  const runtime=createPlaygroundCodeRuntime({
    supportedSoundChips:['square-gb'],useSoundChip:()=>driver.client,
    resolveNoteTarget:driver.resolveNoteTarget,readFile:fs.createFileReader(),
    ensureReady(){
      if(closed)throw Error('Code stopped');
      write(22,128);write(20,119);write(21,0x77);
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
