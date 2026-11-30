// SPDX-License-Identifier: BSD-3-Clause
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';
import {advanceWonderSwanSweep,applyWonderSwanWrite,createWonderSwanMonitor,describeWonderSwanNotes} from './wonderswan_notes.js';

import {drawSampleWindow} from './sample_window.js';

const windowFrames=4410;
function dacLevel(byte,gain) {
  if (gain&2) return (byte-127.5)/128;
  if (gain&1) return ((byte>>1)-63.5)/128;
  return 0;
}

// Read only up to the audible cursor. The player may already have rendered
// the rest of a long wait into its queue, especially after a paused seek.
export function createWonderSwanNoteCursor(buffer,onChange){
  let state,time;
  const targets={wonderswan:{
    writeRegister(reg,value){
      if(applyWonderSwanWrite(state,reg,value))onChange(state,time);
    },
    writeMemory(){}
  }};
  return createStreamMonitorCursor(buffer,{targets,
    reset(header){
      time=0;state=createWonderSwanMonitor(header.wonderswanClock&0x3fffffff);
      onChange(state,0,true);
    },
    advance(frames,end){
      advanceWonderSwanSweep(state,frames,(_ch,offset)=>onChange(state,end-frames+offset));
      time=end;
    },
    snapshot(){return time;}
  });
}

export function createWonderSwanVoiceCursor(buffer,showWave=false,showPitch=false) {
  const ram = new Uint8Array(0x4000), registers = new Uint8Array(32), pcm = [];
  const wave=showWave?{left:new Float32Array(windowFrames),right:new Float32Array(windowFrames),end:0}:null;
  // One period sample per 90 VGM frames, spanning exactly half a second.
  const pitch=showPitch?new Uint16Array(245):null;
  let state, clock, phase, heldLeft, heldRight;
  const targets = {wonderswan:{
    writeRegister(address,value) {
      const r = address >= 0x80 ? address-0x80 : address;
      if (r<0 || r>=32) return;
      if (r===16 && !(registers[16]&32) && (value&32)) pcm.length=0;
      if (r===9 && (registers[16]&32)) {
        if (pcm.length===32) pcm.shift();
        pcm.push(value);
      }
      registers[r]=value;
      applyWonderSwanWrite(state,r,value);
    },
    writeMemory(address,value) {if (address<ram.length) ram[address]=value;}
  }};
  const cursor=createStreamMonitorCursor(buffer,{targets,reset(header) {
    clock=header.wonderswanClock & 0x3fffffff;
    state=createWonderSwanMonitor(clock);
    phase=heldLeft=heldRight=0;
    pitch?.fill(0);
    if(wave){wave.left.fill(0);wave.right.fill(0);wave.end=0;}
    registers.fill(0); ram.fill(0); pcm.length=0;
  },advance(frames,time){
    let start=time-frames;
    if(pitch){
      for(let next=start-start%90+90;next<=time;next+=90){
        advanceWonderSwanSweep(state,next-start);
        pitch[(next/90-1)%pitch.length]=2048-state.channels[2].freq;
        start=next;
      }
    }
    advanceWonderSwanSweep(state,time-start);
    if(!wave)return;
    const enabled=(registers[16]&0x22)===0x22 && (registers[17]&8)!==0;
    const left=dacLevel(registers[9],registers[20]>>2),right=dacLevel(registers[9],registers[20]);
    const rate=Math.floor(clock/128);
    for(let frame=time-frames;frame<time;frame++){
      phase+=rate;
      if(phase>=44100){
        phase%=44100;heldLeft=enabled?left:0;heldRight=enabled?right:0;
      }
      const index=frame%windowFrames;
      wave.left[index]=enabled?heldLeft:0;wave.right[index]=enabled?heldRight:0;
    }
    wave.end=time;
  },snapshot(time) {
    return describeWonderSwanNotes(state,clock).map((note,i)=>{
      const address=(registers[15]<<6)+16*i;
      const voice=note.type==='Voice PCM', noise=note.type==='Noise';
      let detail='RAM 0x'+address.toString(16).toUpperCase().padStart(4,'0');
      let left=registers[8+i]>>>4,right=registers[8+i]&15;
      if (voice) {
        detail='DAC '+registers[9];
        const gain=bits=>bits&2?'1×':bits&1?'½×':'0';
        left=gain(registers[20]>>>2); right=gain(registers[20]);
      } else if (noise) {
        detail='Type '+(registers[14]&7)+' · '+(registers[14]&16?'Running':'Held');
      } else if (note.type==='Sweep') {
        const step=(registers[12]<<24)>>24;
        const ms=8192*((registers[13]&31)+1)*1000/clock;
        detail=(step>=0?'+':'')+step+' / '+ms.toFixed(1)+' ms';
      }
      const recentWrites=voice && !showWave;
      const samples=recentWrites?pcm.slice():noise?[]:Array.from({length:32},(_,j)=>(ram[address+(j>>1)]>>((j&1)*4))&15);
      return {mode:note.type,detail,frequency:voice?'—':String(note.freq),balance:left+' / '+right,
        sweep:i===2?{period:2048-note.freq,hz:clock/(32*(2048-note.freq)),time}:null,
        enabled:note.enabled,samples,maximum:recentWrites?255:15};
    });
  }});
  return {read:cursor.read,wave,pitch};
}

function drawPitch(plot,ring,time){
  const ctx=plot.getContext('2d'),end=Math.floor(time/90);
  ctx.clearRect(0,0,plot.width,plot.height);
  const count=Math.min(end,ring.length);
  if(!count)return;
  const values=Array.from({length:count},(_,i)=>-Math.log2(ring[(end-count+i)%ring.length]));
  const low=Math.min(...values),high=Math.max(...values);
  ctx.strokeStyle='#a52118';ctx.beginPath();
  let previous;
  values.forEach((value,i)=>{
    const x=(ring.length-count+i)*plot.width/ring.length;
    const y=high===low?plot.height/2:3+(high-value)/(high-low)*(plot.height-6);
    if(i)ctx.lineTo(x,previous);else ctx.moveTo(x,y);
    ctx.lineTo(x,y);previous=y;
  });
  ctx.lineTo(plot.width,previous);ctx.stroke();
}

export function mountWonderSwanMonitor(root,buffer) {
  let cursor=createWonderSwanVoiceCursor(buffer), drawnTime=-1;
  root.className='wonderswan-monitor';
  root.innerHTML='<table><thead><tr><th>CH</th><th>Mode</th><th>Wave RAM / last 32 PCM writes</th><th>Settings</th><th>Freq. reg.</th><th>L / R</th><th>Key</th></tr></thead><tbody></tbody></table><p hidden></p>';
  const table=root.querySelector('table'),status=root.querySelector('p');
  const rows=Array.from({length:4},(_,i)=>{
    const row=table.tBodies[0].insertRow(),label=document.createElement('th');
    label.scope='row';label.textContent='CH'+(i+1);row.append(label);
    const mode=row.insertCell(),wave=row.insertCell();
    wave.innerHTML='<svg viewBox="0 0 256 64" preserveAspectRatio="none" aria-hidden="true"><path d="M0 32H256" stroke="#888"/><path fill="none" stroke="currentColor" vector-effect="non-scaling-stroke"/></svg>';
    return {mode,path:wave.querySelector('path:last-child'),detail:row.insertCell(),frequency:row.insertCell(),balance:row.insertCell(),key:row.insertCell()};
  });
  const options=document.createElement('label'),toggle=document.createElement('input');
  toggle.type='checkbox';options.append(toggle,' Voice PCM · last 100 ms');
  table.before(options);
  const panel=document.createElement('div');
  table.tBodies[0].rows[1].cells[2].append(panel);panel.hidden=true;
  const heading=table.tHead.rows[0].cells[2];
  const plots=['Left','Right'].map(side=>{
    const plot=document.createElement('canvas');
    plot.width=192;plot.height=40;plot.style.width='100%';
    plot.setAttribute('aria-label',side+' CH2 Voice PCM waveform');
    panel.append(side,document.createElement('br'),plot,document.createElement('br'));
    return plot;
  });
  const sweepPanel=document.createElement('section'),current=document.createElement('output');
  const inspect=document.createElement('button'),historyLabel=document.createElement('label');
  inspect.type='button';inspect.textContent='CH3';inspect.setAttribute('aria-expanded','false');
  table.tBodies[0].rows[2].cells[0].replaceChildren(inspect);
  const history=document.createElement('input'),plot=document.createElement('canvas');
  history.type='checkbox';historyLabel.append(history,' Show pitch history · last 500 ms');
  plot.width=480;plot.height=64;plot.style.maxWidth='100%';
  plot.setAttribute('aria-label','CH3 pitch history');
  sweepPanel.append(current,' ',historyLabel,document.createElement('br'),plot);
  sweepPanel.hidden=plot.hidden=true;table.after(sweepPanel);
  let pitchTime=-1;
  function refreshCursor(){
    cursor=createWonderSwanVoiceCursor(buffer,toggle.checked,!sweepPanel.hidden && history.checked);
    drawnTime=pitchTime=-1;plot.hidden=true;
  }
  inspect.onclick=()=>{
    sweepPanel.hidden=!sweepPanel.hidden;
    inspect.setAttribute('aria-expanded',String(!sweepPanel.hidden));
    refreshCursor();
  };
  history.onchange=refreshCursor;
  toggle.onchange=()=>{
    refreshCursor();
    panel.hidden=true;heading.textContent=toggle.checked?'Wave RAM / Voice PCM':'Wave RAM / last 32 PCM writes';
  };
  let failed=false;
  return {root,render(position,looping){
    if(failed)return;
    try {
      const voices=cursor.read(Math.max(0,Math.floor(position)),looping);
      status.hidden=!!voices;
      if(!voices){plot.hidden=true;current.textContent='';panel.hidden=true;drawnTime=-1;status.textContent='Reading WonderSwan commands…';return;}
      if(cursor.wave && drawnTime!==cursor.wave.end){
        drawnTime=cursor.wave.end;
        drawSampleWindow(plots[0],cursor.wave.left,drawnTime);
        drawSampleWindow(plots[1],cursor.wave.right,drawnTime);
        panel.hidden=false;
      }
      if(!sweepPanel.hidden){
        const {period,hz,time}=voices[2].sweep;
        const text='CH3 · Period '+period+' clocks · '+hz.toFixed(1)+' Hz';
        if(current.textContent!==text)current.textContent=text;
        if(cursor.pitch && pitchTime!==time){
          drawPitch(plot,cursor.pitch,time);plot.hidden=false;pitchTime=time;
        }
      }
      voices.forEach((v,i)=>{
        const row=rows[i];
        for(const [cell,value] of [[row.mode,v.mode],[row.detail,v.detail],[row.frequency,v.frequency],[row.balance,v.balance],[row.key,v.enabled?'On':'Off']]){
          if(cell.textContent!==value)cell.textContent=value;
        }
        const shape=v.samples.map((s,j)=>(j?'V':'M0 ')+(62-60*s/v.maximum)+'h8').join('');
        if(row.path.getAttribute('d')!==shape)row.path.setAttribute('d',shape);
      });
    }catch(error){failed=true;table.hidden=true;status.hidden=false;status.textContent=error.message;}
  }};
}
