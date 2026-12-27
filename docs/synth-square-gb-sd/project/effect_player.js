// SPDX-License-Identifier: BSD-3-Clause
import {effectPath} from './paths.js';
import {createSfx} from '../sfx.js';
import {streamPlayer} from '../stream_player.js';
import {frame} from '../flow_player.js';
import {compileEffect} from './effects.js';

export function savedEffect(fs,profile,path){
  if(typeof path!=='string'||!effectPath.test(path)||!fs.get(path))
    throw Error('Unknown Project effect: '+String(path));
  return compileEffect(fs.get(path).data,profile,path);
}

// Standalone audition has no score to restore. Power and route one APU,
// then use the same driver records and clock as Project playback.
export function playEffect({context,apu},profile,input){
  let words,call=0,route=0,remaining=Number(!!input.pulse)+Number(!!input.noise);
  const fx=createSfx(profile,(r,v)=>{
    if(r===21)route=v;
    words.push(r<<8|v);
  });
  fx.start(input);
  function next(){
    words=call?[]:[0x1680,0x1477,0x1500];
    remaining-=fx.tick(route).length;
    return {sample:frame(call),call:call++,words,done:!remaining};
  }
  let finish,fail;
  const ended=new Promise((resolve,reject)=>{finish=resolve;fail=reject;});
  const player=streamPlayer(context,apu,next,()=>{},state=>{
    if(state==='End')finish();
  },fail,{ahead:.08});
  player.resume();
  return {ended,stop(){player.stop();finish();}};
}
