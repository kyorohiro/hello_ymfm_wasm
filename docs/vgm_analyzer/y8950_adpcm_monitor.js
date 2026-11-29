// SPDX-License-Identifier: BSD-3-Clause
import {readY8950Adpcm} from '../js/y8950_adpcm_preview.js';
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {mountRegisterReadout} from './register_readout.js';

export function createY8950AdpcmCursor(buffer) {
  const registers = new Uint8Array(0x13);
  let clock, hasCommand;
  const cursor = createPcmMonitorCursor(buffer, header => {
    registers.fill(0);
    clock = header.y8950Clock & 0x3fffffff;
    hasCommand = false;
  }, event => {
    if (event.type !== 'y8950-write' || event.chipIndex || event.register < 7 || event.register >= registers.length) return;
    registers[event.register] = event.value;
    if (event.register === 7) hasCommand = true;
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
    return {...state, command, external:Boolean(control & 32)};
  }};
}

export function mountY8950AdpcmMonitor(root, buffer) {
  root.className = 'y8950-adpcm-monitor';
  const address = value => '0x'+value.toString(16).toUpperCase().padStart(5,'0');
  return mountRegisterReadout(root, 'Y8950 ADPCM', createY8950AdpcmCursor(buffer),
    ['Last command','Data source','Start address','End address (inclusive)','Repeat','Delta-N','Sample rate','Volume'],
    state => [state.command, state.external ? 'External memory' : 'CPU data',
      state.external ? address(state.start) : '—', state.external ? address(state.end-1) : '—',
      state.repeat ? 'On' : 'Off', String(state.deltaN),
      state.playbackRate.toLocaleString('en-US',{maximumFractionDigits:2})+' Hz', state.volume+' / 255']);
}
