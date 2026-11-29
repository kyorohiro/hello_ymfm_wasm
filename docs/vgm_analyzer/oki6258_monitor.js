// SPDX-License-Identifier: BSD-3-Clause
import {createOki6258Registers, oki6258Divisor} from './oki6258_samples.js';
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';

export function createOki6258Cursor(buffer) {
  let registers;
  const ignoreStream = {writeRegister() {}};
  return createStreamMonitorCursor(buffer, {
    reset(header) {
      registers = createOki6258Registers(header.okim6258Clock, header.okim6258Flags);
    },
    // Direct commands for other chips need no targets. Timed stream writes
    // are dispatched separately by the parser as the cursor consumes waits.
    onEvent(event) {
      if (event.type === 'okim6258-write' && !event.chipIndex) registers.write(event.register, event.value);
    },
    targets: {
      okim6258: {writeRegister(r,v) {registers.write(r,v);}},
      resolveChip() {return ignoreStream;},
    },
    snapshot() {return registers.state;},
  });
}

export function mountOki6258Monitor(root, buffer) {
  const cursor = createOki6258Cursor(buffer);
  const fields = document.createElement('dl');
  root.className = 'oki6258-monitor';
  root.append(fields);
  const cells = ['Playback command','Output','Input clock','Divider','Sample rate'].map(label => {
    const term = document.createElement('dt'), value = document.createElement('dd');
    term.textContent = label;
    fields.append(term,value);
    return value;
  });
  const status = document.createElement('p');
  status.hidden = true;
  root.append(status);
  let failed = false;
  return {root, render(position, looping) {
    if (failed) return;
    try {
      const state = cursor.read(Math.max(0,Math.floor(position)),looping);
      status.hidden = Boolean(state);
      if (!state) {status.textContent = 'Reading OKIM6258 commands…'; return;}
      const divisor = oki6258Divisor(state.divider);
      const values = [state.playing ? 'Play' : 'Stop', ['Left + right','Left','Right','Off'][state.pan],
        state.clock+' Hz', '÷'+divisor, (state.clock/divisor).toLocaleString('en-US',{maximumFractionDigits:2})+' Hz'];
      cells.forEach((cell,i) => {if (cell.textContent !== values[i]) cell.textContent = values[i];});
    } catch (error) {
      failed = true;
      status.hidden = false;
      status.textContent = error.message;
    }
  }};
}
