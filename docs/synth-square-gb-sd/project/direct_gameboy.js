// SPDX-License-Identifier: BSD-3-Clause
import {GameboySynth} from '../../js/gameboysynth.js';
import {createGameboyCodeClient} from '../../synth-dmg/code_endpoint.js';
import {frame} from '../flow_player.js';
import {streamPlayer} from '../stream_player.js';

// Independent register state: a Square attack resets its own audition APU.
// Both streams pass through the same Project channel mutes and master gain.
export function directGameboy(ready,onError,editorChannel=()=>0){
  let gates=0,closed=false,call=0;
  const synth=new GameboySynth({transport:{
    reset(){gates=0;ready.reset();},
    writeRegister(r,v){
      ready.apu.writeGameboyApu(r,v);
      if(r===22&&!(v&128))gates=0;
      if(r<20&&r%5===4&&(v&128))gates|=1<<Math.floor(r/5);
      if((r===2||r===7||r===17)&&!(v&248))gates&=~(1<<Math.floor(r/5));
      if(r===10&&!(v&128))gates&=~4;
    }
  }});
  synth.initialize();
  const next=()=>({sample:frame(call),call:call++,words:[]});
  const player=streamPlayer(ready.context,ready.apu,next,()=>{},()=>{},onError,{ahead:.04});
  function stop(){
    if(closed)return;
    closed=true;gates=0;
    player.stop();synth.dispose();
  }
  const client=createGameboyCodeClient({
    metadata:{session:1,channels:4,clock:synth.clock},isCurrent:()=>!closed,dispose:stop,
    invoke(path,args){
      if(path==='getState')return {...synth._getState(),editorSource:['pulse','pulse','wave','noise'][editorChannel()]};
      if(path==='setClock')return synth.clock; // Client validates the fixed clock.
      if(path==='allNotesOff'){
        for(let ch=0;ch<4;ch++)if(gates&(1<<ch))synth.keyOff(ch);
        return;
      }
      const [group,method]=path.split('.');
      const result=method?synth[group][method](...args):synth[group](...args);
      return (method??group)==='keyOff'?true:result;
    }
  });
  player.resume();
  return {client,stop,get sounding(){return gates!==0;},
    target(target,args){
      if(target===client.wave)return {target:client,channel:2};
      if(target===client.noise)return {target:client,channel:3};
      if(target===client||target===client.pulse)return {target:client,channel:args[0]};
      return null;
    }
  };
}
