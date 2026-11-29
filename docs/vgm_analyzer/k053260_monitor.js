// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {createK053260Playback} from './k053260_playback.js';
import {drawWave} from '../synth-cps1/sample-view.js';

export function createK053260Cursor(buffer,index) {
  let core, frame, revision=0;
  function advance(time) {
    const until=Math.floor(time*core.sampleRate()/44100);
    core.inspection.advance(until-frame);
    frame=until;
  }
  const cursor=createPcmMonitorCursor(buffer,header=>{
    core=createK053260Playback(header.k053260Clock & 0x3fffffff);
    frame=0; revision++;
  },(event,time)=>{
    if(event.chipIndex!==index) return;
    if(event.type==='k053260-write') {
      advance(time); core.k053260Target.writeRegister(event.register,event.value);
    } else if(event.type==='k053260-rom-data') {
      advance(time); core.k053260Target.loadSampleMemory(event.data,event.offset,event.memorySize); revision++;
    }
  },advance);
  return {seek:cursor.seek,get state(){return core.inspection;},get clock(){return core.sampleRate()*64;},get revision(){return revision;}};
}

export function mountK053260Monitor(root,buffer,index) {
  const cursor=createK053260Cursor(buffer,index);
  return mountPcmVoicePanel(root,'K053260',4,cursor,['Source','ROM start','Length (bytes)','Playback rate','Volume / pan','Direction / loop'],
    i=>cursor.state.voices[i].playing,(selected,canvas,view)=>{
    const {period,start,length,volume,pan,packed,direction,loop}=cursor.state.settings(selected);
    const rows=[packed?'KADPCM':'PCM','0x'+start.toString(16).toUpperCase().padStart(6,'0'),length,
      (cursor.clock/period).toFixed(1)+' Hz',volume+' / '+pan,(direction<0?'Reverse':'Forward')+' / '+(loop?'On':'Off')];
    canvas.hidden=!length||!cursor.state.hasRom;
    const key=[cursor.revision,start,length,packed,direction].join('/');
    if(canvas.hidden || key===view.waveKey) return rows;
    view.waveKey=key;
    // First pass after key-on. KADPCM starts with predictor zero and decodes
    // the low nibble first at byte offset one, just like the playback core.
    const count=length*(packed?2:1), width=Math.min(canvas.width,count);
    const min=new Float32Array(width).fill(1),max=new Float32Array(width).fill(-1);
    let sample=0;
    for(let i=0;i<count;i++){
      sample=cursor.state.decode(start,direction,packed,i+(packed?2:1),sample);
      const col=Math.floor(i*width/count);
      min[col]=Math.min(min[col],sample/128);max[col]=Math.max(max[col],sample/128);
    }
    drawWave(canvas,min,max);
    return rows;
  });
}

export function mountPcmVoicePanel(root,name,count,cursor,labels,isPlaying,describe) {
  root.className=name.toLowerCase().replaceAll(' ','')+'-monitor';
  root.innerHTML='<div class="fm-channels" role="group" aria-label="Inspect '+name+' voice"></div><dl></dl><canvas width="640" height="96" style="max-width:100%" aria-label="'+name+' sample waveform"></canvas><p hidden></p>';
  const group=root.querySelector('div'),fields=root.querySelector('dl'),canvas=root.querySelector('canvas'),status=root.querySelector('p');
  const values=labels.map(label=>{
    const term=document.createElement('dt'),value=document.createElement('dd');
    term.textContent=label;fields.append(term,value);return value;
  });
  let selected=0,ready=false,failed=false;
  const view={waveKey:null};
  const buttons=Array.from({length:count},(_,i)=>{
    const b=document.createElement('button');b.type='button';b.textContent='CH'+(i+1);
    b.onclick=()=>{selected=i;if(ready) display();};group.append(b);return b;
  });
  function display() {
    buttons.forEach((b,i)=>{
      b.setAttribute('aria-pressed',String(i===selected));
      b.classList.toggle('is-key-on',isPlaying(i));
    });
    const rows=describe(selected,canvas,view);
    rows.forEach((v,i)=>{if(values[i].textContent!==String(v))values[i].textContent=v;});

  }
  return {root,render(position,looping){
    if(failed)return;
    try{
      ready=cursor.seek(Math.max(0,Math.floor(position)),looping);
      fields.hidden=!ready;status.hidden=ready;
      if(ready)display();
      else {canvas.hidden=true;status.textContent='Reading '+name+' commands…';}
    }catch(error){failed=true;ready=false;canvas.hidden=fields.hidden=true;status.hidden=false;status.textContent=error.message;}
  }};
}
