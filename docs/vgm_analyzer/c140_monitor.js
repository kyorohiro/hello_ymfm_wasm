// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {c140SampleRate,createC140State} from './c140_playback.js';
import {createC219State,c219SampleRate} from './c219_playback.js';
import {drawWave} from '../synth-cps1/sample-view.js';

export function createC140Cursor(buffer,index) {
  let state, rate, frame, c219, revision = 0;
  function advance(time) {
    const until = Math.floor(time*rate/44100), frames = until-frame;
    frame = until;
    if (!frames || (!c219 && !state.hasRom)) return;
    // A mode write re-latches the addresses and restarts or stops the voice.
    // Looping voices cannot reach natural key-off while that mode is retained.
    state.voices.forEach((v,ch) => {
      const base = ch*16, step = state.word(base+2);
      const mode = state.regs[base+5];
      if (!v.playing || !step || mode&16 || (c219 && mode&4)) return;
      const distance = v.fraction + frames*step;
      v.fraction = distance % 65536;
      const previous = v.position;
      v.position += Math.floor(distance/65536);
      if (c219 ? previous < v.end && v.position >= v.end : v.position >= v.end-v.start) v.playing = false;
    });
  }
  const cursor = createPcmMonitorCursor(buffer,header => {
    c219 = header.c140Banking === 2;
    state = c219 ? createC219State() : createC140State(header.c140Banking);
    rate = (c219 ? c219SampleRate : c140SampleRate)(header.c140Clock & 0x3fffffff);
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
  const c219 = Boolean(cursor.state.bankFor), name = c219 ? 'C219' : 'C140';
  root.className = 'c140-monitor';
  root.innerHTML = '<div class="fm-channels" role="group" aria-label="Inspect '+name+' voice"></div><p></p><canvas width="640" height="96" style="max-width:100%" aria-label="'+name+' sample waveform"></canvas>';
  const group = root.querySelector('div'), info = root.querySelector('p'), canvas = root.querySelector('canvas');
  let selected = 0, ready = false, failed = false;
  const legends = [];
  const groups = c219 ? Array.from({length:4},() => {
    const fieldset = document.createElement('fieldset'), legend = document.createElement('legend');
    fieldset.append(legend); group.append(fieldset); legends.push(legend); return fieldset;
  }) : [];
  const buttons = Array.from({length:cursor.state.voices.length},(_,i) => {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = 'CH'+(i+1);
    button.onclick = () => {selected=i; if (ready) display();};
    (groups[i>>2] ?? group).append(button); return button;
  });
  const hex = n => '0x'+n.toString(16).toUpperCase().padStart(4,'0');
  const single = {canvas};
  const detail = document.createElement('div');
  detail.append(group,info,canvas);
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  const label = document.createElement('label');
  label.append(toggle,' Show all waveforms');
  root.append(label,detail);
  let table;
  const rows = [];
  function createOverview() {
    table = document.createElement('table');
    table.className = 'psg-channels';
    table.setAttribute('aria-label',name+' channel waveforms');
    const header = table.createTHead().insertRow();
    for (const title of [c219 ? 'Shared bank' : 'Bank','Channel','State','Source','Volume L / R']) {
      const th = document.createElement('th');
      th.scope = 'col'; th.textContent = title; header.append(th);
    }
    let body;
    buttons.forEach((_,i) => {
      if (!body || (c219 && i%4 === 0)) body = table.createTBody();
      const row = body.insertRow();
      let bankCell;
      if (!c219 || i%4 === 0) {
        bankCell = document.createElement(c219 ? 'th' : 'td');
        if (c219) { bankCell.scope = 'rowgroup'; bankCell.rowSpan = 4; }
        row.append(bankCell);
      }
      const title = document.createElement('th'), plot = document.createElement('canvas');
      plot.width = 160; plot.height = 24;
      plot.setAttribute('aria-label',name+' CH'+(i+1)+' sample waveform');
      title.scope = 'row'; title.append('CH'+(i+1),plot); row.append(title);
      rows.push({row,bankCell,canvas:plot,state:row.insertCell(),source:row.insertCell(),volume:row.insertCell()});
    });
    root.append(table);
  }
  toggle.onchange = () => {
    if (!table && toggle.checked) createOverview();
    if (table) table.hidden = !toggle.checked || !ready;
    if (ready) display();
  };
  function showVoice(ch,view) {
    const {regs,voices,word,baseAddress,sampleAt,hasRom} = cursor.state;
    const reg = ch*16, voice = voices[ch], mode = regs[reg+5];
    const unit = c219 ? 2 : 1;
    const start = voice.start ?? unit*word(reg+6), end = voice.end ?? unit*word(reg+8), loop = voice.loop ?? unit*word(reg+10);
    const bank = c219 ? cursor.state.bankFor(ch) : regs[reg+4], base = baseAddress(bank,start);
    const noise = c219 && Boolean(mode&4), codec = mode & (c219 ? 1 : 8);
    const source = noise ? 'Noise' : codec ? (c219 ? 'μ-law PCM' : 'Compressed PCM') : 'Linear PCM';
    const canvas = view.canvas;
    if (view.row) {
      view.row.classList.toggle('is-active',voice.playing);
      for (const [cell,value] of [[view.bankCell,hex(bank)],[view.state,voice.playing ? 'Playing' : 'Idle'],
        [view.source,source],[view.volume,regs[reg+1]+' / '+regs[reg]]]) {
        if (cell && cell.textContent !== value) cell.textContent = value;
      }
    } else {
      const text = source+' · Volume L/R '+regs[reg+1]+'/'+regs[reg]+
      ' · Step '+word(reg+2)+(c219 ? '' : ' · Bank '+hex(bank))+' · Start '+hex(start)+' · End (exclusive) '+hex(end)+
      ' · Loop '+(mode&16 ? 'On' : 'Off')+' '+hex(loop);
      if (info.textContent !== text) info.textContent = text;
    }
    canvas.hidden = noise;
    if (noise) return;
    const key = [cursor.revision,base,end-start,codec].join('/');
    if (key === view.waveKey) return;
    view.waveKey = key;
    const length = hasRom ? Math.max(0,end-start) : 0, width = Math.min(canvas.width,length);
    const min = new Float32Array(width).fill(1), max = new Float32Array(width).fill(-1);
    for (let i=0;i<length;i++) {
      const col = Math.floor(i*width/length), sample = sampleAt(base+i,mode)/32768;
      min[col] = Math.min(min[col],sample); max[col] = Math.max(max[col],sample);
    }
    drawWave(canvas,min,max);
  }
  function display() {
    detail.hidden = toggle.checked;
    if (table) table.hidden = !toggle.checked;
    if (toggle.checked) { rows.forEach((row,i) => showVoice(i,row)); return; }
    buttons.forEach((button,i) => {
      button.setAttribute('aria-pressed',String(i === selected));
      button.classList.toggle('is-key-on',cursor.state.voices[i].playing);
    });
    legends.forEach((legend,i) => {
      const label = 'Bank '+hex(cursor.state.bankFor(i*4));
      if (legend.textContent !== label) legend.textContent = label;
    });
    showVoice(selected,single);
  }
  function showStatus(message) {
    if (table) table.hidden = true;
    detail.hidden = false;
    canvas.hidden = true;
    info.textContent = message;
  }
  return {root,render(position,looping) {
    if (failed) return;
    try {
      ready = cursor.seek(Math.max(0,Math.floor(position)),looping);
      if (ready) display();
      else showStatus('Reading '+name+' commands…');
    } catch (error) {failed = true; ready = false; showStatus(error.message);}
  }};
}
