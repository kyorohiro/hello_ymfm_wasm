// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {createC352Playback} from './c352_playback.js';
import {mountPcmVoicePanel} from './k053260_monitor.js';
import {drawWave} from '../synth-cps1/sample-view.js';

export function createC352Cursor(buffer,index) {
  let core, frame, revision=0;
  function advance(time) {
    const until=Math.floor(time*core.sampleRate()/44100);
    if (until>frame) core.inspection.advance(until-frame);
    frame=until;
  }
  const cursor=createPcmMonitorCursor(buffer,header=>{
    core=createC352Playback(header.c352Clock,header.c352Divider);
    frame=0;revision++;
  },(event,time)=>{
    if(event.chipIndex!==index) return;
    if(event.type==='c352-write') {
      advance(time); core.c352Target.writeRegister(event.register,event.value);
    } else if(event.type==='c352-rom-data') {
      advance(time); core.c352Target.loadSampleMemory(event.data,event.offset,event.memorySize); revision++;
    }
  },advance);
  return {seek:cursor.seek,get state(){return core.inspection;},get revision(){return revision;}};
}

export function mountC352Monitor(root,buffer,index) {
  const cursor=createC352Cursor(buffer,index);
  const labels=['Front L / R','Rear L / R','Source','Step','Bank','Start / end (inclusive)','Loop address','Playback'];
  const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(4,'0');
  const levels=n=>(n>>8)+' / '+(n&255);
  const panel=mountPcmVoicePanel(root,'C352',32,cursor,labels,
    i=>Boolean(cursor.state.voices[i].regs[3]&0x8000),(selected,canvas,view)=>{
    const {voices,hasRom,sampleAt,rearEnabled}=cursor.state;
    const [front,rear,step,flags,bank,start,end,loop]=voices[selected].regs;
    const noise=Boolean(flags&16), reverse=Boolean(flags&1), looping=Boolean(flags&2),pingPong=reverse&&looping;
    const direction=pingPong ? 'Ping-pong · '+(flags&64?'reverse':'forward') : reverse?'Reverse':'Forward';
    const rows=[levels(front),levels(rear)+(rearEnabled?'':' (rear output disabled)'),noise?'Noise':flags&8?'μ-law PCM':'Linear PCM',
      step,hex(bank),hex(start)+' / '+hex(end),hex(loop),direction+(looping?' · Loop':'')+(looping&&!pingPong&&(flags&32)?' · Linked':'')];
    canvas.hidden=noise||!hasRom;
    if(canvas.hidden)return rows;
    const backward=reverse&&!looping;
    const key=[cursor.revision,bank,start,end,backward,flags&8].join('/');
    if(key===view.waveKey)return rows;
    view.waveKey=key;
    const length=((backward?start-end:end-start)&65535)+1, width=Math.min(canvas.width,length);
    const min=new Float32Array(width).fill(1),max=new Float32Array(width).fill(-1);
    const base=((bank<<16)|start)&0xffffff;
    for(let i=0;i<length;i++){
      const col=Math.floor(i*width/length),s=sampleAt(base+(backward?-i:i),flags)/32768;
      min[col]=Math.min(min[col],s);max[col]=Math.max(max[col],s);
    }
    drawWave(canvas,min,max);
    return rows;
  }, ['Source','Front L / R','Rear L / R']);
  root.querySelector('canvas').setAttribute('aria-label','C352 programmed sample waveform');
  return panel;
}
