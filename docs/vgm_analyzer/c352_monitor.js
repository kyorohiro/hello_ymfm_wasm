// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {createC352Playback} from './c352_playback.js';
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
  root.className='c352-monitor';
  root.innerHTML='<div class="fm-channels" role="group" aria-label="Inspect C352 voice"></div><dl></dl><canvas width="640" height="96" style="max-width:100%" aria-label="C352 programmed sample waveform"></canvas><p></p>';
  const group=root.querySelector('div'), fields=root.querySelector('dl'), canvas=root.querySelector('canvas'), status=root.querySelector('p');
  const labels=['Front L / R','Rear L / R','Source','Step','Bank','Start / end (inclusive)','Loop address','Playback'];
  const values=labels.map(label=>{
    const term=document.createElement('dt'),value=document.createElement('dd');
    term.textContent=label; fields.append(term,value); return value;
  });
  let selected=0,ready=false,failed=false,waveKey;
  const buttons=Array.from({length:32},(_,i)=>{
    const b=document.createElement('button');b.type='button';b.textContent='CH'+(i+1);
    b.onclick=()=>{selected=i;if(ready)display();};group.append(b);return b;
  });
  const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(4,'0');
  const levels=n=>(n>>8)+' / '+(n&255);
  function display() {
    const {voices,hasRom,sampleAt,rearEnabled}=cursor.state;
    buttons.forEach((b,i)=>{
      b.setAttribute('aria-pressed',String(i===selected));
      b.classList.toggle('is-key-on',Boolean(voices[i].regs[3]&0x8000));
    });
    const [front,rear,step,flags,bank,start,end,loop]=voices[selected].regs;
    const noise=Boolean(flags&16), reverse=Boolean(flags&1), looping=Boolean(flags&2),pingPong=reverse&&looping;
    const direction=pingPong ? 'Ping-pong · '+(flags&64?'reverse':'forward') : reverse?'Reverse':'Forward';
    const rows=[levels(front),levels(rear)+(rearEnabled?'':' (rear output disabled)'),noise?'Noise':flags&8?'μ-law PCM':'Linear PCM',
      step,hex(bank),hex(start)+' / '+hex(end),hex(loop),direction+(looping?' · Loop':'')+(looping&&!pingPong&&(flags&32)?' · Linked':'')];
    rows.forEach((v,i)=>{if(values[i].textContent!==String(v))values[i].textContent=v;});
    canvas.hidden=noise||!hasRom;
    if(canvas.hidden)return;
    const backward=reverse&&!looping;
    const key=[cursor.revision,bank,start,end,backward,flags&8].join('/');
    if(key===waveKey)return;
    waveKey=key;
    const length=((backward?start-end:end-start)&65535)+1, width=Math.min(canvas.width,length);
    const min=new Float32Array(width).fill(1),max=new Float32Array(width).fill(-1);
    const base=((bank<<16)|start)&0xffffff;
    for(let i=0;i<length;i++){
      const col=Math.floor(i*width/length),s=sampleAt(base+(backward?-i:i),flags)/32768;
      min[col]=Math.min(min[col],s);max[col]=Math.max(max[col],s);
    }
    drawWave(canvas,min,max);
  }
  return {root,render(position,looping){
    if(failed)return;
    try {
      ready=cursor.seek(Math.max(0,Math.floor(position)),looping);
      fields.hidden=!ready; status.hidden=ready;
      if(ready)display();
      else {canvas.hidden=true;status.textContent='Reading C352 commands…';}
    } catch(error){failed=true;ready=false;canvas.hidden=fields.hidden=true;status.hidden=false;status.textContent=error.message;}
  }};
}
