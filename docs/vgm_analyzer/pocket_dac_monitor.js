// SPDX-License-Identifier: BSD-3-Clause
import {drawPocketWave} from '../synth-ngp/stereo-scope.js';
import {timelinePlaybackPosition} from './note_timeline.js';

// CSV time is measured in VGM sample ticks (44100/s), relative to song start.
export function parsePocketDacLog(text) {
  const lines=text.trim().split(/\r?\n/);
  if (lines[0]!=='tick,side,value') throw Error('Expected CSV header: tick,side,value');
  const events=[[],[]];
  let previous=-1;
  for (let i=1;i<lines.length;i++) {
    const match=/^(\d+),(L|R),(\d+)$/.exec(lines[i]);
    if (!match) throw Error('Invalid DAC write on line '+(i+1));
    const tick=Number(match[1]),value=Number(match[3]);
    if (!Number.isSafeInteger(tick) || tick<previous || value>255) throw Error('Invalid tick or byte on line '+(i+1));
    events[match[2]==='L'?0:1].push(tick,value);
    previous=tick;
  }
  return events;
}

export function fillDacWindow(events,end,out) {
  const start=end-out.length+1;
  let low=0,high=events.length/2;
  while(low<high){
    const mid=Math.floor((low+high)/2);
    if(events[mid*2]<start) low=mid+1; else high=mid;
  }
  let pos=2*low, value=pos ? events[pos-1] : 128;
  for(let i=0;i<out.length;i++){
    while(pos<events.length && events[pos]<=start+i){
      value=events[pos+1];pos+=2;
    }
    out[i]=(value-128)/640; // Same byte-to-signal scale as NGP Synth.
  }
}

export function mountPocketDac(root,header,importHost,onLoaded) {
  const label=document.createElement('label'),input=document.createElement('input');
  label.textContent='DAC write log ';
  input.type='file';input.accept='.csv';label.append(input);
  const info=document.createElement('p'),plot=document.createElement('canvas');
  const errorMessage=document.createElement('span');
  errorMessage.setAttribute('role','status');
  info.setAttribute('role','status');
  plot.style.width='100%';plot.style.height='96px';
  plot.setAttribute('aria-label','Left and right DAC waveforms');
  importHost.append(label,errorMessage);
  root.append(info,plot);
  const channels=[new Float32Array(512),new Float32Array(512)];
  let events=[[],[]],last=-1,request=0;
  input.onchange=async()=>{
    const file=input.files[0];
    if(!file)return;
    const token=++request;
    try {
      const next=parsePocketDacLog(await file.text());
      if(token!==request)return;
      if (!next[0].length && !next[1].length) throw Error('The log contains no DAC writes.');
      errorMessage.textContent='';
      events=next;last=-1;
      info.textContent=file.name+' · L '+events[0].length/2+' writes · R '+events[1].length/2+' writes';
      onLoaded();
    } catch(error) {
      if(token!==request)return;
      errorMessage.textContent=error.message;
    }
    input.value='';
  };
  return {root,render(time,looping){
    const end=Math.floor(header.totalSamples ? timelinePlaybackPosition(time,header.totalSamples,header.loopSamples,looping) : time);
    const scale=devicePixelRatio,width=Math.round(plot.clientWidth*scale),height=Math.round(plot.clientHeight*scale);
    if(!width || (width===plot.width && height===plot.height && (last===end || (last>=0 && !events[0].length && !events[1].length))))return;
    if(width!==plot.width)plot.width=width;
    if(height!==plot.height)plot.height=height;
    last=end;
    for(let side=0;side<2;side++)fillDacWindow(events[side],end,channels[side]);
    drawPocketWave(plot.getContext('2d'),width,height,scale,...channels,true);
  }};
}
