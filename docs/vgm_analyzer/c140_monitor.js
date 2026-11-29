// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {c140SampleRate,createC140State} from './c140_playback.js';
import {drawWave} from '../synth-cps1/sample-view.js';

export function createC140Cursor(buffer,index) {
  let state, rate, frame, revision = 0;
  function advance(time) {
    const until = Math.floor(time*rate/44100), frames = until-frame;
    frame = until;
    if (!frames || !state.hasRom) return;
    // A mode write re-latches the addresses and restarts or stops the voice.
    // Looping voices cannot reach natural key-off while that mode is retained.
    state.voices.forEach((v,ch) => {
      const base = ch*16, step = state.word(base+2);
      if (!v.playing || !step || state.regs[base+5]&16) return;
      const distance = v.fraction + frames*step;
      v.fraction = distance % 65536;
      v.position += Math.floor(distance/65536);
      if (v.position >= v.end-v.start) v.playing = false;
    });
  }
  const cursor = createPcmMonitorCursor(buffer,header => {
    state = createC140State(header.c140Banking);
    rate = c140SampleRate(header.c140Clock & 0x3fffffff);
    frame = 0; revision++;
  },(event,time) => {
    if (event.chipIndex !== index) return;
    if (event.type === 'c140-write') {
      advance(time); state.writeRegister(event.register,event.value);
    } else if (event.type === 'c140-rom-data') {
      advance(time); state.loadSampleMemory(event.data,event.offset,event.memorySize); revision++;
    }
  },advance);
  return {seek:cursor.seek,get state(){return state;},get revision(){return revision;}};
}

export function mountC140Monitor(root,buffer,index) {
  const cursor = createC140Cursor(buffer,index);
  root.className = 'c140-monitor';
  root.innerHTML = '<div class="fm-channels" role="group" aria-label="Inspect C140 voice"></div><p></p><canvas width="640" height="96" style="max-width:100%" aria-label="C140 sample waveform"></canvas>';
  const group = root.querySelector('div'), info = root.querySelector('p'), canvas = root.querySelector('canvas');
  let selected = 0, waveKey, ready = false, failed = false;
  const buttons = Array.from({length:24},(_,i) => {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = 'CH'+(i+1);
    button.onclick = () => {selected=i; if (ready) display();};
    group.append(button); return button;
  });
  const hex = n => '0x'+n.toString(16).toUpperCase().padStart(4,'0');
  function display() {
    const {regs,voices,word,baseAddress,sampleAt,hasRom} = cursor.state;
    buttons.forEach((button,i) => {
      button.setAttribute('aria-pressed',String(i === selected));
      button.classList.toggle('is-key-on',voices[i].playing);
    });
    const reg = selected*16, voice = voices[selected], mode = regs[reg+5];
    const start = voice.start ?? word(reg+6), end = voice.end ?? word(reg+8), loop = voice.loop ?? word(reg+10);
    const bank = regs[reg+4], base = baseAddress(bank,start);
    const text = (mode&8 ? 'Compressed' : 'Linear')+' PCM · Volume L/R '+regs[reg+1]+'/'+regs[reg]+
      ' · Step '+word(reg+2)+' · Bank '+hex(bank)+' · Start '+hex(start)+' · End (exclusive) '+hex(end)+
      ' · Loop '+(mode&16 ? 'On' : 'Off')+' '+hex(loop);
    if (info.textContent !== text) info.textContent = text;
    const key = [cursor.revision,base,end-start,mode&8].join('/');
    if (key === waveKey) return;
    waveKey = key;
    const length = hasRom ? Math.max(0,end-start) : 0, width = Math.min(canvas.width,length);
    const min = new Float32Array(width).fill(1), max = new Float32Array(width).fill(-1);
    for (let i=0;i<length;i++) {
      const col = Math.floor(i*width/length), sample = sampleAt(base+i,mode)/32768;
      min[col] = Math.min(min[col],sample); max[col] = Math.max(max[col],sample);
    }
    drawWave(canvas,min,max);
  }
  return {root,render(position,looping) {
    if (failed) return;
    try {
      ready = cursor.seek(Math.max(0,Math.floor(position)),looping);
      canvas.hidden = !ready;
      if (ready) display();
      else info.textContent = 'Reading C140 commands…';
    } catch (error) {failed = true; ready = false; canvas.hidden = true; info.textContent = error.message;}
  }};
}
