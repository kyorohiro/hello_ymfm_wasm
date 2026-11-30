// SPDX-License-Identifier: BSD-3-Clause
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';
import {applyWonderSwanWrite,createWonderSwanMonitor,describeWonderSwanNotes} from './wonderswan_notes.js';

import {drawSampleWindow} from './sample_window.js';

const windowFrames=4410;
function dacLevel(byte,gain) {
  if (gain&2) return (byte-127.5)/128;
  if (gain&1) return ((byte>>1)-63.5)/128;
  return 0;
}

export function createWonderSwanVoiceCursor(buffer,showWave=false) {
  const ram = new Uint8Array(0x4000), registers = new Uint8Array(32), pcm = [];
  const wave=showWave?{left:new Float32Array(windowFrames),right:new Float32Array(windowFrames),end:0}:null;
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
    state=createWonderSwanMonitor();
    phase=heldLeft=heldRight=0;
    if(wave){wave.left.fill(0);wave.right.fill(0);wave.end=0;}
    registers.fill(0); ram.fill(0); pcm.length=0;
  },advance:showWave ? (frames,time)=>{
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
  }:undefined,snapshot() {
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
        enabled:note.enabled,samples,maximum:recentWrites?255:15};
    });
  }});
  return {read:cursor.read,wave};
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
  toggle.onchange=()=>{
    cursor=createWonderSwanVoiceCursor(buffer,toggle.checked);drawnTime=-1;
    panel.hidden=true;heading.textContent=toggle.checked?'Wave RAM / Voice PCM':'Wave RAM / last 32 PCM writes';
  };
  let failed=false;
  return {root,render(position,looping){
    if(failed)return;
    try {
      const voices=cursor.read(Math.max(0,Math.floor(position)),looping);
      status.hidden=!!voices;
      if(!voices){panel.hidden=true;drawnTime=-1;status.textContent='Reading WonderSwan commands…';return;}
      if(cursor.wave && drawnTime!==cursor.wave.end){
        drawnTime=cursor.wave.end;
        drawSampleWindow(plots[0],cursor.wave.left,drawnTime);
        drawSampleWindow(plots[1],cursor.wave.right,drawnTime);
        panel.hidden=false;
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
