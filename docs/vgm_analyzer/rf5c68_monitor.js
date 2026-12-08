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
      const end = (start + length) & 0xffff;
      const reason = length === ram.length ? 'Full RAM scanned' : present[end] ? '0xFF marker' : 'Unwritten RAM';
      return {min,max,length,end,reason};
    }
  };
}

const hex = n => '0x'+n.toString(16).toUpperCase().padStart(4,'0');

function drawSampleRange(canvas, wave, channel) {
  drawWave(canvas, wave.min, wave.max);
  const offset = (channel.loopAddress - channel.startAddress) & 0xffff;
  const inside = offset < wave.length;
  const ctx = canvas.getContext('2d');
  if (wave.length) {
    ctx.fillStyle = '#ffa764';
    ctx.fillRect(canvas.width - 2, 0, 2, canvas.height);
  }
  if (inside) {
    ctx.fillStyle = '#73deff';
    ctx.fillRect(Math.floor(canvas.width * offset / wave.length), 0, 1, canvas.height);
  }
  return 'Loop ' + hex(channel.loopAddress) + (inside ? '' : ' (outside waveform)') +
    ' · ' + wave.reason + ' at ' + hex(wave.end);
}

export function mountRf5cWaveMonitor(root,buffer,chip,channelTable) {
  root.id = chip+'WaveMonitor';
  root.innerHTML = '<div class="fm-channels" role="group" aria-label="Inspect '+chip.toUpperCase()+' channel"></div><p></p><canvas width="640" height="96" style="max-width:100%" aria-label="Wave RAM from sample start"></canvas><small></small>';
  const group = root.querySelector('div'), info = root.querySelector('p');
  const canvas = root.querySelector('canvas'), caption = root.querySelector('small');
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  const label = document.createElement('label');
  label.append(toggle, ' Show all PCM waveforms');
  const detail = document.createElement('div');
  detail.append(group, info, canvas, caption);
  root.append(detail);
  const overview = document.createElement('div');
  overview.hidden = true;
  root.prepend(label);
  root.append(overview);
  const plots = [];
  let table = channelTable;
  toggle.onchange = () => {
    if (toggle.checked && !plots.length) {
      if (!table) {
        table = document.createElement('table');
        table.className = 'psg-channels sample-cards';
        table.setAttribute('aria-label', 'RF5C68 PCM channels');
        const header = table.createTHead().insertRow();
        for (const name of ['Channel','Enable','Volume','Pan L','Pan R','Step','Start','Loop']) {
          const cell = document.createElement('th');
          cell.scope = 'col';
          cell.textContent = name;
          header.append(cell);
        }
        table.createTBody();
        overview.style.overflowX = 'auto';
        overview.append(table);
      }
      for (let i = 0; i < 8; i++) {
        const name = 'PCM' + (i + 1);
        const plot = document.createElement('canvas');
        plot.width = 160;
        plot.height = 24;
        plot.style.maxWidth = '100%';
        plot.style.display = 'block';
        plot.style.margin = '2px auto 0';
        plot.setAttribute('aria-label', name + ' sample waveform');
        if (!channelTable) {
          const row = table.tBodies[0].insertRow();
          const title = document.createElement('th');
          title.scope = 'row';
          title.textContent = name;
          row.append(title);
          for (const heading of Array.from(table.tHead.rows[0].cells).slice(1)) {
            row.insertCell().dataset.label = heading.textContent;
          }
        }
        plots.push({plot, key: null});
      }
    }
    if (channelTable) {
      channelTable.classList.toggle('sample-cards', toggle.checked);
      detail.hidden = toggle.checked;
      if (!toggle.checked) plots.forEach(({plot}) => plot.remove());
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
    detail.hidden = toggle.checked;
    overview.hidden = Boolean(channelTable) || !toggle.checked;
    canvas.hidden = caption.hidden = toggle.checked;
    if (toggle.checked) {
      const waves = new Map();
      plots.forEach((entry, i) => {
        const row = table.tBodies[0].rows[i];
        if (!row) return;
        const channel = channels[i];
        if (!channelTable) {
          row.classList.toggle('is-active', state.enabled && channel.enabled);
          const values = [channel.enabled ? 'ON' : 'OFF', channel.volume, channel.panLeft,
            channel.panRight, channel.step, hex(channel.startAddress), hex(channel.loopAddress)];
          values.forEach((value, j) => {
            const cell = row.cells[j + 1];
            if (cell.textContent !== String(value)) cell.textContent = String(value);
          });
        }
        if (entry.plot.parentElement !== row.cells[0]) row.cells[0].append(entry.plot);
        const start = channel.startAddress;
        const key = [start, channel.loopAddress, cursor.revision].join('-');
        if (entry.key === key) return;
        if (!waves.has(start)) waves.set(start, cursor.waveform(start, entry.plot.width));
        const wave = waves.get(start);
        const summary = drawSampleRange(entry.plot, wave, channel);
        row.dataset.waveSummary = summary;
        entry.plot.setAttribute('aria-description', summary);
        entry.key = key;
      });
      return;
    }
    const key = [ch.startAddress, ch.loopAddress, cursor.revision].join('-');
    if (waveKey === key) return;
    waveKey = key;
    const wave = cursor.waveform(ch.startAddress,canvas.width);
    caption.textContent = wave.length + ' bytes from ' + hex(ch.startAddress) + ' · ' + drawSampleRange(canvas, wave, ch);
  }
  function showStatus(message) {
    if (channelTable) plots.forEach(({plot}) => {
      if (plot.parentElement) delete plot.closest('tr').dataset.waveSummary;
      plot.remove();
    });
    detail.hidden = false;
    info.textContent = message;
    overview.hidden = canvas.hidden = true;
    caption.textContent = '';
    waveKey = null;
  }
  return {
    root,
    render(position,looping) {
      if (!cursor) return;
      try {
        ready = cursor.seek(Math.max(0,Math.floor(position)),looping);
        if (ready) display();
        else showStatus('Reading '+chip.toUpperCase()+' commands…');
      } catch (error) {
        cursor = null;
        ready = false;
        showStatus(error.message);
      }
    }
  };
}
