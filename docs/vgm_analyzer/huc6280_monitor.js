// SPDX-License-Identifier: BSD-3-Clause
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';
import {createHuc6280VgmRegisterState} from '../synth-huc6280/song_state.js';

import {drawSampleWindow} from './sample_window.js';

export function createHuc6280Cursor(buffer, showDda = false) {
  let state, controls, history, time, windows, levels, noise;
  function reset(header) {
    state = createHuc6280VgmRegisterState(header.huc6280Clock & 0x3fffffff);
    controls = new Uint8Array(8);
    history = Array.from({length:8}, () => []);
    if (showDda) {
      windows = Array.from({length:6}, () => new Float32Array(4410));
      levels = new Uint8Array(8);
      noise = new Uint8Array(8);
    }
    time = 0;
  }
  function writeRegister(register,value) {
    register &= 15;
    if (register > 9) return;
    const ch = state.selectedChannel;
    if (register === 4) {
      if (!(controls[ch]&64) && (value&64)) history[ch].length = 0;
      controls[ch] = value;
    }
    if (register === 6 && (controls[ch]&64)) {
      if (history[ch].length === 32) history[ch].shift();
      history[ch].push(value&31);
      if (showDda) levels[ch] = value & 31;
    }
    if (showDda && register === 7) noise[ch] = value & 128;
    state.write(register,value,time);
  }
  const targets = {huc6280:{writeRegister, writeStream(port,register,value) {
    const saved = state.selectedChannel;
    if (port !== 255) writeRegister(register>>>4,port);
    writeRegister(register&15,value);
    if (port !== 255) writeRegister(register>>>4,saved);
  }}};
  const cursor = createStreamMonitorCursor(buffer,{reset,targets,
    advance(n,position){
      if (showDda) {
        windows.forEach((ring,ch) => {
          const active = (controls[ch]&0xc0) === 0xc0 && !(ch >= 4 && noise[ch]);
          const level = active ? (levels[ch]-16)/16 : 0;
          const from = time % ring.length, first = Math.min(n,ring.length-from);
          ring.fill(level,from,from+first);
          if (first<n) ring.fill(level,0,n-first);
        });
      }
      time=position;state.advance(n,time);
    },
    snapshot:position=>state.snapshot(position)});
  return {get windows(){return windows;},get history(){return history;},read:cursor.read};
}

export function mountHuc6280Monitor(root,buffer) {
  let cursor = createHuc6280Cursor(buffer);
  root.className = 'huc6280-monitor';
  root.innerHTML = '<label><input type="checkbox"> Show DDA output · last 100 ms (before volume and pan)</label><table><thead><tr><th>CH</th><th>Mode</th><th>Wave RAM / last 32 DDA writes</th><th>Period</th><th>Volume</th><th>L / R</th><th>Key</th></tr></thead><tbody></tbody></table><p hidden></p>';
  const table = root.querySelector('table'), status = root.querySelector('p');
  const toggle = root.querySelector('input'), heading = table.tHead.rows[0].cells[2];
  let drawn = -1;
  toggle.onchange = () => {
    cursor = createHuc6280Cursor(buffer,toggle.checked);
    heading.textContent = toggle.checked ? 'Wave RAM / DDA output' : 'Wave RAM / last 32 DDA writes';
    cells.forEach(row => {row.plot.hidden = !toggle.checked;});
    drawn = -1;
  };
  const cells = Array.from({length:6},(_,i) => {
    const row = table.tBodies[0].insertRow();
    const name = document.createElement('th');
    name.scope='row'; name.textContent='CH'+(i+1); row.append(name);
    const mode=row.insertCell(), wave=row.insertCell();
    wave.innerHTML='<svg viewBox="0 0 256 64" preserveAspectRatio="none" aria-hidden="true"><path d="M0 32H256" stroke="#888"/><path fill="none" stroke="currentColor" vector-effect="non-scaling-stroke"/></svg>';
    const path = wave.lastChild.lastChild;
    const plot = document.createElement('canvas');
    plot.width = 192; plot.height = 40; plot.style.width = '100%';
    plot.setAttribute('aria-label','CH'+(i+1)+' DDA output');
    plot.hidden = true;
    wave.append(plot);
    return {mode, path, plot, period:row.insertCell(), volume:row.insertCell(), balance:row.insertCell(), key:row.insertCell()};
  });
  let failed=false;
  return {root, render(position,looping) {
    if (failed) return;
    try {
      const snap=cursor.read(Math.max(0,Math.floor(position)),looping);
      status.hidden=!!snap; table.hidden=!snap;
      if (!snap) {status.textContent='Reading HuC6280 commands…';return;}
      cells.forEach((row,i) => {
        const r=snap.registers[i], noise=i>=4 && (r[7]&128), dda=!!(r[4]&64);
        const lfo=i<2 && (snap.globals[9]&3);
        const mode=noise?'Noise · '+(r[7]&31):dda?'PCM/DDA':lfo?(i?'LFO source':'LFO carrier'):'Wave';
        const period=r[2]+(r[3]<<8);
        for (const [cell,value] of [[row.mode,mode],[row.period,noise||dda?'—':String(period)],
          [row.volume,String(r[4]&31)],[row.balance,(r[5]>>>4)+' / '+(r[5]&15)],[row.key,r[4]&128?'On':'Off']]) {
          if (cell.textContent!==value) cell.textContent=value;
        }
        const samples=toggle.checked ? snap.waveforms[i] : noise?[]:dda?cursor.history[i]:snap.waveforms[i];
        if (toggle.checked && drawn !== snap.positionFrames) {
          drawSampleWindow(row.plot,cursor.windows[i],snap.positionFrames);
        }
        let d='', gap=true;
        samples.forEach((v,j)=>{
          if(v===null){gap=true;return;}
          const y=62-v*60/31;
          d+=(gap?'M'+(j*8)+' ':'V')+y+'h8';
          gap=false;
        });
        if (row.path.getAttribute('d')!==d) row.path.setAttribute('d',d);
      });
      drawn = snap.positionFrames;
    } catch(error) {failed=true;table.hidden=true;status.hidden=false;status.textContent=error.message;}
  }};
}
