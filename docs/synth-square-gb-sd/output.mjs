// SPDX-License-Identifier: BSD-3-Clause
// CH2 and mixer writes for the synthetic experiment D. Index 0 is INIT.
import {traceFlow,compilePulseFlow} from './flow.js';
import {GameboyApuAudioEngine} from '../js/gameboyapuaudioengine.js';
import {getNodePlaybackFactory} from '../../tetorica_src/cli/render.js';

export function outputTrace(legend,duty,mode){
  const park=[[8,255],[9,7]];
  const attack=[[7,240],[8,6],[9,135]];
  const trace=Array.from({length:104},()=>[]);
  trace[0]=[[22,128],[20,119],[21,255],[22,255],[7,16],...park,[20,119],[21,255]];
  trace[1]=[...(legend?park:[]),[6,duty<<6],...attack,...(mode==='late'?[]:park)];
  trace[3]=[[8,6],[9,7],[7,240],[9,135]];
  trace[13]=park;
  if(mode==='rest'){
    trace[25]=attack;
    trace[27]=trace[3];
    trace[37]=park;
  }else if(mode==='late')trace[97]=park;
  else if(mode==='cut')trace[13]=[[7,0]];
  else if(mode==='hold')trace[13]=[];
  else if(mode!=='end')throw Error('Unknown output case');
  if(legend&&['end','rest','late'].includes(mode)){
    trace[mode==='late'?98:mode==='rest'?38:14]=[...park,[6,0],[7,16],[9,135],[21,238]];
  }
  return trace;
}

export async function outputEngine(outputSampleRate){
  return GameboyApuAudioEngine.create({outputSampleRate,moduleFactory:await getNodePlaybackFactory('gameboy_apu')});
}

export function renderWindows(engine,trace){
  engine.reset();
  const frame=i=>Math.round(i*70224*engine.sampleRate()/4194304);
  const output=new Float32Array(frame(trace.length));
  for(let i=0;i<trace.length;i++){
    for(const [r,v] of trace[i])engine.writeGameboyApu(r,v);
    const {left,right}=engine.processFrames(frame(i+1)-frame(i));
    if(!left.every((x,j)=>Number.isFinite(x)&&x===right[j]))throw Error('Expected finite identical L/R');
    output.set(left,frame(i));
  }
  function window(start,end){
    const pcm=output.subarray(frame(start),frame(end));
    const mean=pcm.reduce((sum,x)=>sum+x,0)/pcm.length;
    const ac=Math.sqrt(pcm.reduce((sum,x)=>sum+(x-mean)**2,0)/pcm.length);
    return {mean,ac,peak:pcm.reduce((m,x)=>Math.max(m,Math.abs(x)),0)};
  }
  return window;
}

export function measure(engine,trace){
  const window=renderWindows(engine,trace);
  return {before:window(5,13),boundary:window(13,14),during:window(15,25),after:window(28,32),tail:window(99,104)};
}

// Experiment J. Only the isolated Pulse 2 is routed to the output.
export function gateTrace(level){
  const trace=compilePulseFlow(traceFlow(Uint8Array.of(0,255),0x500b),{
    volume:{address:0x5100,bytes:Uint8Array.from(level)},
    vibrato:{address:0x5200,bytes:Uint8Array.of(255,0)}});
  trace[0]=[[22,128],[20,119],[21,34]];
  trace[1].unshift([6,128]);
  return trace;
}
