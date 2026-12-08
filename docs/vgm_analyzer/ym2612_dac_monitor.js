// SPDX-License-Identifier: BSD-3-Clause
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';
import {drawSampleWindow} from './sample_window.js';

export function createYm2612DacCursor(buffer, chipIndex, plot) {
  let state, parser;
  const write = (register,value,port=0) => {
    if (port !== 0) return;
    if (register === 0x2a) state.value = value;
    if (register === 0x2b) state.enabled = Boolean(value & 128);
  };
  const target = {writeRegister:write}, ignore = {writeRegister() {}};
  return createStreamMonitorCursor(buffer, {
    reset(header,vgm) {
      parser = vgm;
      state = {enabled:false,value:128,end:0,ring:plot ? new Float32Array(4410) : null};
    },
    targets:{
      ym2612:chipIndex === 0 ? target : ignore,
      resolveChip:(chip,index) => chip === 'ym2612' && index === chipIndex ? target : ignore,
    },
    onEvent(event) {
      // The compact 0x8n command queues a DAC byte ahead of its wait.
      const pending = parser.pendingYm2612DataBankWrite;
      if (pending) {
        if (!chipIndex) write(0x2a,pending.value,pending.port);
        parser.pendingYm2612DataBankWrite = null;
      }
      if (event.type === 'ym2612-write' && (event.chipIndex ?? 0) === chipIndex) {
        write(event.register,event.value,event.port);
      }
    },
    advance(count,time) {
      state.end = time;
      const ring = state.ring;
      if (!ring) return;
      const from = (time-count)%ring.length;
      const first = Math.min(count,ring.length-from);
      const level = state.enabled ? (state.value-128)/128 : 0;
      ring.fill(level,from,from+first);
      if (first<count) ring.fill(level,0,count-first);
    },
    snapshot() {return state;},
  });
}

export function mountYm2612DacMonitor(root,buffer,getChipIndex) {
  const panel = root.querySelector('[data-dac-monitor]');
  const overview = root.querySelector('.fm-overview');
  const status = panel.querySelector('output'), details = panel.querySelector('details'), plot = panel.querySelector('canvas');
  details.open = false;
  let cursor, index, plotting;
  const drawn = new Map();
  return {root,render(position,looping) {
    const figure = overview.hidden ? null : overview.querySelector('.overview-dac');
    if (panel.hidden && !figure) return;
    const wantWave = Boolean(figure) || (!panel.hidden && details.open);
    const next = getChipIndex();
    if (!cursor || index !== next || plotting !== wantWave) {
      index = next; plotting = wantWave; drawn.clear();
      cursor = createYm2612DacCursor(buffer,index,plotting);
    }
    const state = cursor.read(Math.max(0,Math.floor(position)),looping);
    const text = state ? 'CH6 · '+(state.enabled ? 'DAC' : 'FM')+' · DAC byte '+state.value : 'Reading CH6 DAC commands…';
    if (status.textContent !== text) status.textContent = text;
    plot.hidden = !state;
    if (figure) figure.hidden = !state?.enabled;
    if (!state || !plotting) return;
    function draw(canvas) {
      if (drawn.get(canvas) === state.end) return;
      drawSampleWindow(canvas,state.ring,state.end);
      drawn.set(canvas,state.end);
    }
    if (!panel.hidden && details.open) draw(plot);
    if (figure && !figure.hidden) draw(figure.querySelector('canvas'));
  }};
}
