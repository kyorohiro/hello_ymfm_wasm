// SPDX-License-Identifier: BSD-3-Clause
import {createPsgMonitor,applyPsgWrite} from './psg_monitor.js';
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';
import {drawSampleWindow} from './sample_window.js';

const frames = 4410;
const voices = ['Tone 1','Tone 2','Tone 3','Noise'];

export function createPsgVolumeCursor(buffer,chipIndex=0) {
  let state;
  const rings = voices.map(() => new Float32Array(frames));
  const target = {write:value => applyPsgWrite(state,value,0)};
  const ignore = {write(){},writeRegister(){}};
  return createStreamMonitorCursor(buffer,{
    targets:{psg:chipIndex===0 ? target : ignore, resolveChip:() => ignore},
    onEvent(event) {
      if(event.type==='psg-write' && (event.chipIndex??0)===chipIndex) target.write(event.value);
    },
    reset() {
      state=createPsgMonitor('psg');
      for(const ring of rings) ring.fill(-1);
    },
    advance(count,end) {
      const start=(end-count)%frames, first=Math.min(count,frames-start);
      rings.forEach((ring,ch)=>{
        // Display the 16 written attenuation steps, with silence at the bottom.
        const height=1-2*state.registers[2*ch+1]/15;
        ring.fill(height,start,start+first);
        if(first<count) ring.fill(height,0,count-first);
      });
    },
    snapshot:end=>({rings,end,registers:state.registers}),
  });
}

export function mountPsgVolumeHistory(root,buffer,chipIndex) {
  const label=document.createElement('label'), toggle=document.createElement('input');
  toggle.type='checkbox';label.append(toggle,' Show volume history · last 100 ms');
  const panel=document.createElement('div'), status=document.createElement('small');
  panel.hidden=true;root.append(label,status,panel);
  const rows=voices.map(name=>{
    const row=document.createElement('div'), caption=document.createElement('span'), plot=document.createElement('canvas');
    plot.width=256;plot.height=32;plot.style.maxWidth='100%';
    plot.setAttribute('aria-label',name+' attenuation history');
    row.append(caption,document.createElement('br'),plot);panel.append(row);
    return {caption,plot,name};
  });
  let cursor,drawn;
  toggle.onchange=()=>{
    cursor=toggle.checked?createPsgVolumeCursor(buffer,chipIndex):null;
    drawn=undefined;panel.hidden=true;status.textContent='';
  };
  return {root,render(position,looping){
    if(!cursor)return;
    const result=cursor.read(Math.max(0,Math.floor(position)),looping);
    if(!result){panel.hidden=true;drawn=undefined;status.textContent=' Reading PSG commands…';return;}
    if(drawn===result.end)return;
    drawn=result.end;status.textContent='';panel.hidden=false;
    rows.forEach(({caption,plot,name},ch)=>{
      caption.textContent=name+' · Attenuation '+result.registers[2*ch+1];
      drawSampleWindow(plot,result.rings[ch],result.end);
    });
  }};
}
