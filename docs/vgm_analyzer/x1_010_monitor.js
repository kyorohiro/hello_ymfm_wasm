// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {drawWave} from '../synth-cps1/sample-view.js';

import {SongSampleMemory} from '../synth-cps1/song-samples.js';

export function createX1010Cursor(buffer,index=0,onKey) {
  const ram=new Uint8Array(8192),phase=new Uint32Array(16),envPhase=new Uint32Array(16);
  const waveVersions=new Uint32Array(32);
  let coverage,rom,romVersion=0,clock,frame;
  function advance(time) {
    if (!Number.isFinite(time)) return;
    const until=Math.floor(time*clock/(44100*512)),frames=until-frame;
    if (!frames) return;
    frame=until;
    for (let ch=0;ch<16;ch++) {
      const base=ch*8,status=ram[base];
      if (!(status&1)) continue;
      const divide=status>>>7;
      if (status&2) {
        const envStep=ram[base+4];
        let active=frames;
        if (status&4) {
          const remaining=128*1024-envPhase[ch];
          if (remaining<=0) active=0;
          else if (envStep) active=Math.min(frames,Math.ceil(remaining/envStep));
        }
        phase[ch]+=active*((ram[base+2]+256*ram[base+3])>>divide);
        envPhase[ch]+=active*envStep;
        if (active<frames) ram[base]&=0xfe;
      } else {
        const end=((256-ram[base+5])-ram[base+4])*4096*16;
        const step=(ram[base+2]>>divide)||4;
        const active=Math.min(frames,Math.max(0,Math.ceil((end-phase[ch])/step)));
        phase[ch]+=active*step;
        if (active<frames) ram[base]&=0xfe;
      }
    }
  }
  const cursor=createPcmMonitorCursor(buffer,header=>{
    clock=header.x1010Clock & 0x3fffffff;
    coverage=new SongSampleMemory();frame=0;rom=new Int8Array();romVersion++;
    ram.fill(0);phase.fill(0);envPhase.fill(0);waveVersions.fill(0);
  },(event,time)=>{
    if (event.chipIndex!==index) return;
    if (event.type==='x1010-rom-data') {
      const size=Math.min(event.memorySize,0x100000);
      coverage.observe(event.offset,Math.max(0,Math.min(event.data.length,size-event.offset)),size);
      if (rom.length!==size) rom=new Int8Array(size);
      if (event.offset<size) rom.set(event.data.subarray(0,size-event.offset),event.offset);
      romVersion++;
    } else if (event.type==='x1010-write') {
      const {register:r,value}=event;
      if(r>=ram.length)return;
      let keyOn=false;
      if (r<128) {
        advance(time);
        if (!(r&7) && (value&1) && !(ram[r]&1)) {phase[r>>3]=envPhase[r>>3]=0;keyOn=true;}
      }
      if (r>=4096 && ram[r]!==value) waveVersions[(r-4096)>>7]++;
      ram[r]=value;
      if(keyOn) onKey?.(r>>3,time);
    }
  },advance);
  return {seek:cursor.seek,ram,envPhase,waveVersions,get coverage(){return coverage;},get clock(){return clock;},get rom(){return rom;},get romVersion(){return romVersion;}};
}

const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(5,'0');
export function drawX1010Wave(canvas,bytes) {
  const width=Math.min(bytes.length,canvas.width),min=new Float32Array(width).fill(1),max=new Float32Array(width).fill(-1);
  for(let i=0;i<bytes.length;i++){
    const col=Math.floor(i*width/bytes.length),v=bytes[i]/128;
    min[col]=Math.min(min[col],v);max[col]=Math.max(max[col],v);
  }
  drawWave(canvas,min,max);
}

export function drawLevels(canvas,left,right) {
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  ctx.fillStyle='#10191a';ctx.fillRect(0,0,w,h);
  for (const [lane,values] of [left,right].entries()) {
    ctx.strokeStyle=lane?'#68c8e8':'#a5df69';
    ctx.beginPath();
    values.forEach((vol,i)=>{
      const y=(lane+1)*h/2-2-vol*(h/2-4)/15;
      const x=i*w/values.length;
      if (i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
      ctx.lineTo((i+1)*w/values.length,y);
    });
    ctx.stroke();
  }
}

export function mountX1010Monitor(root,buffer,index,mutes,toggleMute,openInstrument,instrumentMatch,mountList) {
  const waveAtKeyOn=Array(16);
  const cursor=createX1010Cursor(buffer,index,ch=>{
    waveAtKeyOn[ch]=cursor.ram[ch*8]&2 ? instrumentMatch?.(cursor,ch) : null;
  });
  root.className='x1010-monitor';
  root.innerHTML='<div class="x1010-channels" role="group" aria-label="Inspect X1-010 channel"></div><div><strong></strong> <button type="button" class="mute">Mute</button> <button type="button" class="open-instrument" disabled>Open in Instrument</button></div><div class="x1010-plots"><figure><figcaption></figcaption><canvas width="512" height="88"></canvas></figure><figure><figcaption></figcaption><canvas width="512" height="88"></canvas></figure></div>';
  const group=root.firstElementChild,title=root.querySelector('strong'),mute=root.querySelector('.mute');
  const [wave,levels]=root.querySelectorAll('canvas'),[source,volume]=root.querySelectorAll('figcaption');
  const list=mountList?.(root,buffer,index);
  let lastTime=-1,selected=0,ready=false,failed=false,lastWave='';
  const buttons=Array.from({length:16},(_,ch)=>{
    const button=document.createElement('button');
    button.type='button';button.setAttribute('aria-label','CH'+(ch+1));
    button.onclick=()=>{selected=ch;if(ready)display();};group.append(button);return button;
  });
  const open=root.querySelector('.open-instrument');
  open.onclick=()=>openInstrument((cursor.ram[selected*8]&2 && waveAtKeyOn[selected]) || instrumentMatch(cursor,selected));
  mute.onclick=()=>{toggleMute(selected);display();};
  function display(){
    list?.update(cursor,mutes);
    const {ram}=cursor,b=8*selected,status=ram[b],isWave=Boolean(status&2);
    buttons.forEach((button,ch)=>{
      const s=ram[8*ch],label='CH'+(ch+1)+' · '+(s&2?'Wave':'PCM');
      if(button.textContent!==label) button.textContent=label;
      button.setAttribute('aria-pressed',String(ch===selected));
      button.classList.toggle('is-key-on',Boolean(s&1));
      button.title=(s&1?'Playing':'Idle')+(mutes[ch]?' · Muted':'');
    });
    const start=ram[b+4]<<12,end=(256-ram[b+5])<<12;
    const waveId=ram[b+1],envId=ram[b+5],env=envId<<7;
    const level=isWave?ram[env+((cursor.envPhase[selected]>>>10)&127)]??0:ram[b+1];
    title.textContent='CH'+(selected+1)+' · '+(status&1?'Playing':'Idle')+' · '+(isWave?'Wave':'PCM');
    open.disabled=!ready || !openInstrument;
    mute.setAttribute('aria-pressed',String(mutes[selected]));
    source.textContent=isWave?'Wave RAM · '+waveId:'PCM · '+hex(start)+'–'+hex(end)+' (end exclusive)';
    volume.textContent=isWave?'Envelope '+envId+' · '+(status&4?'Once':'Repeat')+' · L / R':'Volume · L '+(level>>>4)+' / R '+(level&15);
    const key=isWave?[cursor.romVersion,'wave',waveId,cursor.waveVersions[waveId]].join('/'):
      [cursor.romVersion,'pcm',start,end].join('/');
    if (key!==lastWave){
      lastWave=key;
      const bytes=isWave?new Int8Array(ram.buffer).subarray(4096+128*waveId,4096+128*(waveId+1)):cursor.rom.subarray(start,end);
      drawX1010Wave(wave,bytes);
    }
    const values=isWave?ram.subarray(env,env+128):Uint8Array.of(level);
    drawLevels(levels,values.map(v=>v>>>4),values.map(v=>v&15));
  }
  return {root,dispose:list?.dispose,render(time,looping){
    if(failed)return;
    try {
      if(time<lastTime)waveAtKeyOn.fill(null);
      lastTime=time;
      ready=cursor.seek(Math.max(0,Math.floor(time)),looping);
      if(ready)display();else {list?.update(null,mutes);title.textContent='Reading X1-010 commands…';}
    }catch(error){failed=true;ready=false;list?.update(null,mutes);title.textContent=error.message;}
  }};
}
