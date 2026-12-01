// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {createYmz280bPlayback} from './ymz280b_playback.js';
import {SongSampleMemory} from '../synth-cps1/song-samples.js';
import {drawWave} from '../synth-cps1/sample-view.js';

export function createYmz280bCursor(buffer,index) {
  let core, frame, coverage, revision=0;
  function advance(time) {
    const until=Math.floor(time*core.sampleRate()/44100);
    core.inspection.advance(until-frame);
    frame=until;
  }
  const cursor=createPcmMonitorCursor(buffer,header=>{
    core=createYmz280bPlayback(header.ymz280bClock & 0x3fffffff);
    coverage=new SongSampleMemory();
    frame=0;
    revision++;
  },(event,time)=>{
    if (event.chipIndex!==index) return;
    if (event.type==='ymz280b-write') {
      advance(time);
      const address=core.ymz280bTarget.writeRegister(event.register,event.value);
      if (address!==undefined) {
        coverage.observe(address,1,core.inspection.rom.length);
        revision++;
      }
    } else if (event.type==='ymz280b-rom-data') {
      core.ymz280bTarget.loadSampleMemory(event.data,event.offset,event.memorySize);
      coverage.observe(event.offset,event.data.length,event.memorySize);
      revision++;
    }
  },advance);
  return {seek:cursor.seek,get coverage(){return coverage;},get state(){return core.inspection;},get revision(){return revision;}};
}

const formats=['—','ADPCM4','PCM8','PCM16'];
const address=nibble=>'0x'+(nibble>>>1).toString(16).toUpperCase().padStart(6,'0');

export function mountYmz280bMonitor(root,buffer,index,mutes,toggleMute,openInstrument,mountList) {
  const cursor=createYmz280bCursor(buffer,index);
  root.className='ymz280b-monitor';
  root.innerHTML='<table class="psg-channels" aria-label="YMZ280B voices"><thead><tr><th>Channel</th><th>State</th><th>Format</th><th>Level</th><th>Pan</th><th>Mute</th></tr></thead><tbody></tbody></table><p aria-live="off"></p><canvas width="640" height="96" style="max-width:100%" aria-label="Selected YMZ280B waveform"></canvas> <button type="button" disabled>Open in Instrument</button>';
  const tbody=root.querySelector('tbody'),caption=root.querySelector('p'),canvas=root.querySelector('canvas');
  const open=root.lastElementChild;
  open.onclick=()=>{
    if (!ready || open.disabled) return;
    const voice=cursor.state.voices[selected];
    const start=voice.addresses[0]>>>1,end=voice.addresses[3]>>>1;
    openInstrument({mode:voice.mode,start,end,bytes:cursor.state.rom.slice(start,end)});
  };
  const list=mountList?.(root,buffer,index);
  let selected=0, ready=false, waveKey='', pending=0;
  function setText(node,text) {
    if (node.textContent!==String(text)) node.textContent=text;
  }
  const rows=Array.from({length:8},(_,ch)=>{
    const row=tbody.insertRow(), select=document.createElement('button'), mute=document.createElement('button');
    select.type=mute.type='button';
    select.textContent='CH'+(ch+1);
    mute.textContent='Mute';
    mute.setAttribute('aria-label','Mute CH'+(ch+1));
    row.insertCell().append(select);
    const cells=Array.from({length:4},()=>row.insertCell());
    row.insertCell().append(mute);
    select.onclick=()=>{selected=ch;if(ready) display();};
    mute.onclick=()=>{toggleMute(ch);mute.setAttribute('aria-pressed',String(mutes[ch]));};
    return {row,select,mute,cells};
  });

  function updateWave(v) {
    const key=[cursor.revision,v.mode,...v.addresses,v.loop].join('/');
    if (key===waveKey) return;
    waveKey=key;
    cancelAnimationFrame(pending);
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#10191a';ctx.fillRect(0,0,canvas.width,canvas.height);
    const reader=cursor.state.sampleReader(v);
    canvas.setAttribute('aria-busy',String(Boolean(reader)));
    if (!reader) return;
    const width=Math.min(reader.count,canvas.width);
    const min=new Float32Array(width),max=new Float32Array(width);
    const [start,loopStart,loopEnd,end]=v.addresses;
    const loop=v.loop;
    let offset=0;
    function chunk() {
      const limit=Math.min(reader.count,offset+16384);
      for (;offset<limit;offset++) {
        const col=Math.floor(offset*width/reader.count),value=reader.read();
        if (!offset || Math.floor((offset-1)*width/reader.count)!==col) min[col]=max[col]=value;
        else { min[col]=Math.min(min[col],value);max[col]=Math.max(max[col],value); }
      }
      drawWave(canvas,min,max);
      if (loop && loopEnd>loopStart) {
        const left=Math.max(start,loopStart),right=Math.min(end,loopEnd);
        if(right>left) {
          ctx.fillStyle='rgba(65,175,229,.38)';
          ctx.fillRect((left-start)*canvas.width/(end-start),0,
            Math.max(1,(right-left)*canvas.width/(end-start)),canvas.height);
        }
      }
      if (offset<reader.count) pending=requestAnimationFrame(chunk);
      else canvas.setAttribute('aria-busy','false');
    }
    chunk();
  }

  function display() {
    list?.update(cursor,mutes);
    rows.forEach(({row,select,mute,cells},ch)=>{
      const v=cursor.state.voices[ch];
      select.setAttribute('aria-pressed',String(selected===ch));
      mute.setAttribute('aria-pressed',String(mutes[ch]));
      row.classList.toggle('is-active',v.playing);
      [v.playing?'Playing':'Idle',formats[v.mode],v.level,v.pan].forEach((value,i)=>setText(cells[i],value));
    });
    const v=cursor.state.voices[selected], [start,loopStart,loopEnd,end]=v.addresses;
    const loop=v.loop ? address(loopStart)+'–'+address(loopEnd) : 'Off';
    setText(caption,'CH'+(selected+1)+' · ROM '+address(start)+'–'+address(end)+' · Loop '+loop+' · End exclusive');
    open.disabled=!v.mode || end<=start ||
      !cursor.coverage.ranges.some(([a,b])=>a<=start/2 && end/2<=b);
    updateWave(v);
  }
  let failed=false;
  return {root,dispose(){list?.dispose();cancelAnimationFrame(pending);},render(position,looping){
    if (failed) return;
    try {
      ready=cursor.seek(Math.max(0,Math.floor(position)),looping);
      if (ready) display();
      else {list?.update(null,mutes);open.disabled=true;setText(caption,'Reading YMZ280B commands…');}
    } catch(error) {
      list?.update(null,mutes);failed=true;ready=false;open.disabled=true;cancelAnimationFrame(pending);setText(caption,error.message);
    }
  }};
}
