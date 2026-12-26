// SPDX-License-Identifier: BSD-3-Clause
import {chipOutput} from './chip_output.js';
import {frame} from './flow_player.js';

export function streamGbs(next){
  let call=0,sample=0;
  return ()=>{
    const words=[];
    for(const event of next()){
      if(event.type==='wait')sample+=event.samples;
      else words.push(event.register<<8|event.value);
    }
    return {call:call++,sample,words};
  };
}

export function streamLabel(state,{sample,call,words}){
  const writes=state==='Paused'?' · '+words.length+' APU writes':'';
  return state+' · '+(sample/44100).toFixed(3)+' s · '+(call?'PLAY '+call:'INIT')+writes;
}

// One call of lookahead supplies the interval even when the GBS timer changes.
// Keep only scheduled ticks. A pause retains their PCM and exact sample offset.
export function streamPlayer(context,apu,next,snapshot,display,fail,{ahead=.3}={}){
  const queue=[],rate=44100;
  let pending,timer,offset=0,shown,closed=false;
  function render(){
    const tick=pending??next();
    pending=tick.done?null:next();
    const count=(pending?.sample??frame(tick.call+1))-tick.sample;
    for(const word of tick.words)apu.writeGameboyApu(word>>8,word&255);
    if(count){
      const pcm=apu.processFrames(count);
      tick.buffer=context.createBuffer(2,count,rate);
      tick.buffer.copyToChannel(pcm.left,0);
      tick.buffer.copyToChannel(pcm.right,1);
    }
    tick.view=snapshot(tick);
    tick.count=count;
    return tick;
  }
  function detach(){
    clearInterval(timer);timer=null;
    for(const tick of queue){
      tick.node?.stop();tick.node?.disconnect();tick.node=null;
    }
  }
  function stop(){closed=true;detach();queue.length=0;}
  function guard(action){
    if(closed)return;
    try{action();}catch(error){stop();fail(error);}
  }
  function advance(){
    const now=context.currentTime;
    while(queue.length&&queue[0].until<=now){
      const tick=queue.shift();
      tick.node?.disconnect();
      if(tick.done){stop();display('End',tick);return false;}
    }
    return true;
  }
  function pump(){
    if(!advance())return;
    let end=queue.at(-1)?.until??context.currentTime+.015;
    const horizon=context.currentTime+(globalThis.document?.hidden?1.5:ahead);
    while(end<horizon&&!queue.at(-1)?.done){
      if(queue.length>=1024)throw Error('GBS timer too fast for streaming');
      const tick=render();
      queue.push(tick);
      tick.start=end;
      end=tick.until=end+tick.count/rate;
      schedule(tick,0);
    }
    if(shown!==queue[0])display('Playing',shown=queue[0]);
  }
  function schedule(tick,skip){
    if(!tick.buffer)return;
    const node=tick.node=context.createBufferSource();
    node.buffer=tick.buffer;
    node.connect(chipOutput(context));
    node.start(tick.start+skip/rate,skip/rate);
  }
  function resume(){
    guard(()=>{
      let end=context.currentTime+.015-offset/rate;
      for(const tick of queue){
        tick.start=end;
        end=tick.until=end+tick.count/rate;
        schedule(tick,offset);offset=0;
      }
      shown=null;
      timer=setInterval(()=>guard(pump),20);
      pump();
    });
  }
  function pause(){
    if(!advance())return;
    if(!queue.length)queue.push(render());
    const tick=queue[0];
    offset=Math.max(0,Math.floor((context.currentTime-tick.start)*rate)||0);
    detach();
    display('Paused',tick);
  }
  function step(){
    guard(()=>{
      if(timer)return;
      const previous=queue.shift();
      if(previous?.done){stop();display('End',previous);return;}
      offset=0;
      if(!queue.length)queue.push(render());
      display('Paused',queue[0]);
    });
  }
  async function seek(from){
    for(let i=0;i<from&&!closed;i++){
      if(render().done)throw Error('Reached end before selected PLAY');
      if(i%100===99)await new Promise(resolve=>setTimeout(resolve,0));
    }
  }
  return {stop,step,resume,seek,toggle:()=>timer?guard(pause):resume()};
}
