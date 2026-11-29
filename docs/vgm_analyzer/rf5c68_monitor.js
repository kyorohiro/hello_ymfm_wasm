// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {drawWave} from '../synth-cps1/sample-view.js';
import {createRf5c164Monitor,applyRf5c164Write,describeRf5c164Monitor} from './rf5c164_monitor.js';

// Replay the chip writes up to the audible sample. Keep one RAM image even for
// tracks that repeatedly upload different instruments to the same address.
export function createRf5cWaveCursor(buffer,chip) {
  const write = chip+'-write', data = chip+'-data', memoryWrite = chip+'-memory-write';
  let state, ram, present, revision = 0;
  const cursor = createPcmMonitorCursor(buffer,() => {
    state = createRf5c164Monitor();
    ram = new Uint8Array(65536);
    present = new Uint8Array(65536);
    revision++;
  },(event,next,parser) => {
    if (!event.chipIndex && event.type === write) {
      applyRf5c164Write(state,event.register,event.value,next,parser.position);
    } else if (!event.chipIndex && (event.type === data || event.type === memoryWrite)) {
      const offset = (state.ramBank << 12) | event.offset;
      const bytes = event.data ?? Uint8Array.of(event.value);
      ram.set(bytes,offset); present.fill(1,offset,offset+bytes.length); revision++;
    }
  });
  return {
    get state() {return state;}, get revision() {return revision;},
    seek:cursor.seek,
    waveform(start,width) {
      let length = 0;
      while (length < ram.length) {
        const address = (start+length) & 65535;
        if (!present[address] || ram[address] === 255) break;
        length++;
      }
      const columns = Math.min(width,length);
      const min = new Float32Array(columns).fill(1), max = new Float32Array(columns).fill(-1);
      for (let i=0;i<length;i++) {
        const byte = ram[(start+i) & 65535], sample = (byte & 128 ? byte & 127 : -byte)/128;
        const col = Math.floor(i*columns/length);
        min[col] = Math.min(min[col],sample); max[col] = Math.max(max[col],sample);
      }
      return {min,max,length};
    }
  };
}

export function mountRf5cWaveMonitor(root,buffer,chip) {
  root.id = chip+'WaveMonitor';
  root.innerHTML = '<div class="fm-channels" role="group" aria-label="Inspect '+chip.toUpperCase()+' channel"></div><p></p><canvas width="640" height="96" style="max-width:100%" aria-label="Wave RAM from sample start"></canvas><small></small>';
  const group = root.querySelector('div'), info = root.querySelector('p');
  const canvas = root.querySelector('canvas'), caption = root.querySelector('small');
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  const label = document.createElement('label');
  label.append(toggle, ' Show all PCM waveforms');
  const overview = document.createElement('div');
  overview.hidden = true;
  root.prepend(label);
  root.append(overview);
  const plots = [];
  toggle.onchange = () => {
    if (toggle.checked && !plots.length) {
      for (let i = 0; i < 8; i++) {
        const row = document.createElement('div');
        const title = document.createElement('div');
        title.textContent = 'PCM' + (i + 1);
        const plot = document.createElement('canvas');
        plot.width = canvas.width;
        plot.height = 48;
        plot.style.maxWidth = '100%';
        plot.setAttribute('aria-label', title.textContent + ' sample waveform');
        row.append(title, plot);
        overview.append(row);
        plots.push({plot, key: null});
      }
    }
    if (ready) display();
  };
  let cursor = createRf5cWaveCursor(buffer,chip), selected = 0, waveKey, ready = false;
  const buttons = Array.from({length:8},(_,i) => {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = 'CH'+(i+1);
    button.onclick = () => {selected = i; if (ready) display();};
    group.append(button); return button;
  });
  const hex = n => '0x'+n.toString(16).toUpperCase().padStart(4,'0');
  function display() {
    const state = cursor.state, channels = describeRf5c164Monitor(state,true,0,false).channels;
    buttons.forEach((b,i) => {
      b.setAttribute('aria-pressed',String(i === selected));
      b.classList.toggle('is-key-on',state.enabled && channels[i].enabled);
    });
    const ch = channels[selected];
    const text = 'Volume '+ch.volume+' · Pan L/R '+ch.panLeft+'/'+ch.panRight+' · Step '+ch.step+
      ' · Start '+hex(ch.startAddress)+' · Loop '+hex(ch.loopAddress);
    if (info.textContent !== text) info.textContent = text;
    overview.hidden = !toggle.checked;
    canvas.hidden = caption.hidden = toggle.checked;
    if (toggle.checked) {
      const waves = new Map();
      plots.forEach((entry, i) => {
        const start = channels[i].startAddress;
        const key = start + '-' + cursor.revision;
        if (entry.key === key) return;
        if (!waves.has(start)) waves.set(start, cursor.waveform(start, entry.plot.width));
        const wave = waves.get(start);
        drawWave(entry.plot, wave.min, wave.max);
        entry.key = key;
      });
      return;
    }
    const key = ch.startAddress+'-'+cursor.revision;
    if (waveKey === key) return;
    waveKey = key;
    const wave = cursor.waveform(ch.startAddress,canvas.width);
    drawWave(canvas,wave.min,wave.max);
    caption.textContent = wave.length ? 'Wave RAM · '+wave.length+' bytes from '+hex(ch.startAddress) : 'No sample bytes before the loop marker or unwritten RAM.';
  }
  return {
    root,
    render(position,looping) {
      if (!cursor) return;
      try {
        ready = cursor.seek(Math.max(0,Math.floor(position)),looping);
        if (ready) display();
        else {info.textContent = 'Reading '+chip.toUpperCase()+' commands…'; overview.hidden = canvas.hidden = true; caption.textContent = ''; waveKey = null;}
      } catch (error) {cursor = null; ready = false; info.textContent = error.message; overview.hidden = canvas.hidden = true; caption.textContent = '';}
    }
  };
}
