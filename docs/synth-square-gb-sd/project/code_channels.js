// SPDX-License-Identifier: BSD-3-Clause
import {frame} from '../flow_player.js';
import {chipOutput} from '../chip_output.js';
import {createSfx} from '../sfx.js';

// One render clock and one APU. Each preview supplies just its own registers.
// Discard its private boot writes and merge only its own bits of NR51.
export function codeChannels({apu,context,reset},profile,onError){
  const slots=new Map(),nodes=new Set(),held=new Set();
  let timer,next,call=0,pan=0,fx,completion,finishAt;
  function write(r,v){
    if(r===21)pan=v;
    apu.writeGameboyApu(r,v);
  }
  function route(ch,bits){
    const mask=17<<ch;
    write(21,pan&~mask|bits&mask);
  }
  function send(ch,words){
    for(const word of words){
      const r=word>>8,v=word&255;
      if(r===21)route(ch,v);
      else if(Math.floor(r/5)===ch||ch===2&&r>=32&&r<48)write(r,v);
    }
  }
  function off(ch){
    const slot=slots.get(ch);
    if(!slot)return;
    slots.delete(ch);
    if(!held.has(ch)){
      send(ch,slot.voice.noteOff());
      route(ch,0);
    }
  }
  function release(ch,length){
    const slot=slots.get(ch);
    if(!slot)return;
    length??=slot.releaseFrames;
    if(slot.attack||!length)off(ch);
    else slot.releasing??={length,offset:0};
  }
  function finish(){
    completion?.();completion=null;finishAt=undefined;
  }
  function stop(){
    clearInterval(timer);timer=null;
    for(const node of nodes){node.stop();node.disconnect();}
    nodes.clear();slots.clear();held.clear();fx=null;finish();
  }
  function pump(){
    try{
      const now=context.currentTime;
      if(now>=finishAt)finish();
      next=Math.max(now,next);
      while(next<now+.05&&(slots.size||held.size)){
        if(held.size){
          for(const channel of fx.tick(pan)){
            const ch=channel-1;
            if(held.delete(ch))route(ch,0);
          }
          if(!held.size)finishAt=next+(frame(call+1)-frame(call))/44100;
        }
        let fades;
        for(const [ch,slot] of slots){
          if(slot.releasing){(fades??=[])[ch]=slot.releasing;continue;}
          if(held.has(ch))continue;
          send(ch,slot.attack??slot.voice.tick());
          slot.attack=null;
        }
        const count=frame(call+1)-frame(call);
        call++;
        const buffer=context.createBuffer(apu.outputs,count,44100);
        apu.render(buffer,count,0,fades);
        // The rendered tail belongs to the old note. REST is driver-specific.
        fades?.forEach((fade,ch)=>{
          fade.offset+=count;
          if(fade.offset>=fade.length)off(ch);
        });
        const node=context.createBufferSource();
        nodes.add(node);
        node.buffer=buffer;node.connect(chipOutput(context));
        node.onended=()=>{nodes.delete(node);node.disconnect();};
        node.start(next);next+=count/44100;
      }
    }catch(e){stop();onError(e);}
  }
  function start(){
    if(timer)return;
    reset();write(22,128);write(20,119);write(21,0);
    next=context.currentTime;
    timer=setInterval(pump,12);
    if(held.size)pump();else queueMicrotask(pump);
  }
  function on(ch,voice,midi,loop,releaseFrames){
    off(ch);
    const attack=voice.noteOn(midi,loop);
    slots.set(ch,{voice,attack,releaseFrames});
    start();
  }
  function effect(input){
    const engine=createSfx(profile,write);
    engine.start(input);
    if(completion&&!slots.size)stop();
    finish();
    for(const ch of held)route(ch,0);
    held.clear();
    fx=engine;
    for(const [ch,stream] of [[0,input.pulse],[3,input.noise]]){
      if(!stream?.bytes[0])continue;
      off(ch);
      held.add(ch);
    }
    if(!held.size)return Promise.resolve();
    const ended=new Promise(resolve=>completion=resolve);
    start();
    return ended;
  }
  return {on,release,stop,effect,
    get draining(){
      return !completion&&(slots.size||nodes.size)>0&&[...slots.values()].every(slot=>slot.releasing);
    },
    get sounding(){return !!(slots.size||completion);}
  };
}
