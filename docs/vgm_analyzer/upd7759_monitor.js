// SPDX-License-Identifier: BSD-3-Clause
import {createUpd7759Playback} from './upd7759_playback.js';
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';

export function createUpd7759Cursor(buffer,index=0){
  const wave=new Float32Array(4096);
  let core,frame,tail;
  function advance(time){
    const target=Math.floor(time*core.sampleRate()/44100);
    // Skip old samples on a seek. Keep a short rolling window before the mixer.
    const count=Math.min(target-frame,wave.length);
    if(count<=0)return;
    if(target-frame>count)core.inspection.advance(target-frame-count);
    const {left}=core.processFrames(count);
    for(let i=0;i<count;i++)wave[tail++ & 4095]=left[i];
    frame=target;
  }
  const cursor=createPcmMonitorCursor(buffer,header=>{
    core=createUpd7759Playback((header.upd7759Clock&~0x40000000)>>>0);
    frame=tail=0;
    wave.fill(0);
  },(e,time)=>{
    if(e.chipIndex!==index || !e.type.startsWith('upd7759-'))return;
    advance(time);
    if(e.type==='upd7759-write')core.upd7759Target.writeRegister(e.register,e.value);
    else core.upd7759Target.loadSampleMemory(e.data,e.offset,e.memorySize);
  },advance);
  return {...cursor,settings:()=>core.inspection.settings(),sample:i=>wave[(tail+i)&4095]};
}

export function mountUpd7759Monitor(root,buffer,index){
  const cursor=createUpd7759Cursor(buffer,index);
  root.className='upd7759-monitor';
  root.style.overflowX='auto';
  const table=document.createElement('table');
  const head=table.createTHead().insertRow(),row=table.createTBody().insertRow();
  const labels=['Mode','State','Sample ID','Bank','Address','FIFO','Block','Rate','Nibbles left','Level'];
  const cells=labels.map(label=>{
    const th=document.createElement('th');
    th.textContent=label;
    head.append(th);
    return row.insertCell();
  });
  const canvas=document.createElement('canvas');
  canvas.width=1024;
  canvas.height=96;
  canvas.style.width='100%';
  canvas.setAttribute('aria-label','µPD7759 decoded output before Mixer');
  root.append(table,canvas);
  const ctx=canvas.getContext('2d');
  const hex=(v,n)=>'$'+v.toString(16).toUpperCase().padStart(n,'0');
  return {root,render(time,loop){
    if(!cursor.seek(time,loop))return;
    const s=cursor.settings(), data=s.playing && (s.header&192) && s.header<192;
    const values=[s.stream?'Stream':'ROM',s.playing?'Busy':'Idle',
      s.stream||!s.starts?'—':s.id,s.stream?'—':s.bank,s.stream||!s.starts?'—':hex(s.address,5),
      s.stream?s.buffered+' / 63':'—',s.starts?hex(s.header,2):'—',
      data&&s.hz?Math.round(s.hz)+' Hz':'—',data?s.nibbles:'—',s.level];
    cells.forEach((cell,i)=>{if(cell.textContent!==String(values[i]))cell.textContent=values[i];});
    ctx.clearRect(0,0,1024,96);
    ctx.strokeStyle=getComputedStyle(root).color;
    ctx.beginPath();
    for(let i=0;i<4096;i++)ctx.lineTo(i/4,48-46*cursor.sample(i));
    ctx.stroke();
  }};
}
