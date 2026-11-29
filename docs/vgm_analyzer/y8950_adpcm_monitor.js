// SPDX-License-Identifier: BSD-3-Clause
import {createY8950AdpcmPreview, readY8950Adpcm} from '../js/y8950_adpcm_preview.js';
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {mountRegisterReadout} from './register_readout.js';

import {createOpnaWritePort} from './opn_adpcm_monitor.js';

export function createY8950AdpcmCursor(buffer, captureWaves = false) {
  const registers = new Uint8Array(0x13);
  let clock, hasCommand, memory, hit, writePort, memoryChanged;
  const adpcmRegisters = registers.subarray(7);
  const cursor = createPcmMonitorCursor(buffer, header => {
    registers.fill(0);
    clock = header.y8950Clock & 0x3fffffff;
    hasCommand = false;
    memory = captureWaves ? new Uint8Array(0) : null;
    hit = null;
    memoryChanged = false;
    writePort = createOpnaWritePort();
  }, event => {
    if (captureWaves && event.type === 'opl-sample-data' && event.chip === 'y8950' && !event.chipIndex) {
      if (event.memorySize !== memory.length) {
        const resized = new Uint8Array(event.memorySize);
        resized.set(memory.subarray(0, resized.length));
        memory = resized;
      }
      memory.set(event.data, event.offset);
      memoryChanged = true;
      return;
    }
    if (event.type !== 'y8950-write' || event.chipIndex || event.register < 7 || event.register >= registers.length) return;
    registers[event.register] = event.value;
    if (event.register === 7) hasCommand = true;
    if (!captureWaves) return;
    const offset = writePort(adpcmRegisters, event.register - 7);
    if (offset !== undefined && offset < memory.length) {
      memory[offset] = event.value;
      memoryChanged = true;
    }
    if (event.register !== 7 || (event.value & 0xc1) !== 0x80) return;
    if (!(event.value & 32)) {
      hit = {message:'CPU-fed playback · no external memory waveform'};
      return;
    }
    const {start,end} = readY8950Adpcm(registers, clock);
    if (!memoryChanged && hit?.start === start && hit.end === end) return;
    memoryChanged = false;
    // Retain an onset snapshot across subsequent RAM writes. Bound work per trigger.
    const previewEnd = Math.min(end, start + 4096);
    hit = {start,end};
    if (end > start && previewEnd <= memory.length) hit.bytes = memory.slice(start,previewEnd);
    else hit.message = 'External sample memory unavailable for this range';
  });
  return {read(position, looping) {
    if (!cursor.seek(position, looping)) return null;
    const state = readY8950Adpcm(registers, clock);
    const control = registers[7];
    let command = '—';
    if (hasCommand) {
      if (control & 1) command = 'Reset';
      else if (state.playing) command = 'Start';
      else if ((control & 0xc0) === 0xc0) command = 'Record';
      else command = 'Idle';
    }
    return {...state, command, hit, external:Boolean(control & 32)};
  }};
}

export function mountY8950AdpcmMonitor(root, buffer) {
  root.className = 'y8950-adpcm-monitor';
  const address = value => '0x'+value.toString(16).toUpperCase().padStart(5,'0');
  const readout = mountRegisterReadout(root, 'Y8950 ADPCM', createY8950AdpcmCursor(buffer),
    ['Last command','Data source','Start address','End address (inclusive)','Repeat','Delta-N','Sample rate','Volume'],
    state => [state.command, state.external ? 'External memory' : 'CPU data',
      state.external ? address(state.start) : '—', state.external ? address(state.end-1) : '—',
      state.repeat ? 'On' : 'Off', String(state.deltaN),
      state.playbackRate.toLocaleString('en-US',{maximumFractionDigits:2})+' Hz', state.volume+' / 255']);

  const details = document.createElement('details');
  details.innerHTML = '<summary>Last external ADPCM waveform</summary><output></output><br><canvas width="512" height="64" style="max-width:100%" aria-label="Y8950 ADPCM waveform" hidden></canvas>';
  root.append(details);
  const plot = details.querySelector('canvas'), status = details.querySelector('output');
  let waveCursor, drawn;
  details.ontoggle = () => {
    if (!details.open) {waveCursor = drawn = undefined; plot.hidden = true; status.textContent = '';}
  };
  return {root, render(position, looping) {
    readout.render(position, looping);
    if (!details.open) return;
    waveCursor ??= createY8950AdpcmCursor(buffer, true);
    const state = waveCursor.read(Math.max(0,Math.floor(position)), looping);
    if (!state) {
      drawn = undefined; plot.hidden = true; status.textContent = 'Reading Y8950 commands…'; return;
    }
    const hit = state.hit;
    if (hit === drawn) return;
    drawn = hit;
    plot.hidden = !hit?.bytes;
    if (plot.hidden) {status.textContent = hit?.message ?? 'No ADPCM start yet'; return;}
    const {waveform,frames} = createY8950AdpcmPreview(hit.bytes);
    const ctx = plot.getContext('2d'), mid = plot.height/2;
    ctx.fillStyle = '#10191a'; ctx.fillRect(0,0,plot.width,plot.height);
    ctx.fillStyle = '#345248'; ctx.fillRect(0,mid,plot.width,1);
    ctx.strokeStyle = '#a5df69'; ctx.beginPath();
    waveform.forEach((v,i) => {
      const x = i*plot.width/(waveform.length-1), y = mid-v*(mid-1);
      if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y);
    });
    ctx.stroke();
    status.textContent = address(hit.start)+' – '+address(hit.end-1)+' · '+frames+' of '+((hit.end-hit.start)*2)+' samples';
  }};
}
