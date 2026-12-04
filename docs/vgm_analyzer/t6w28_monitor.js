// SPDX-License-Identifier: BSD-3-Clause
import {T6W28} from '../synth-ngp/t6w28.js';
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';

export function mountPocketMonitor(root, buffer) {
  let chip;
  const cursor = createStreamMonitorCursor(buffer, {
    targets: {},
    reset() { chip = new T6W28(44100); },
    onEvent(event) {
      if (event.type === 'psg-write') chip.write(event.chipIndex ? 0 : 1, event.value);
    },
    snapshot: () => chip.reg,
  });
  const table = document.createElement('table');
  table.createCaption().textContent = 'T6W28 · Neo Geo Pocket';
  const header = table.createTHead().insertRow();
  for (const label of ['Voice', 'Period / clock', 'Noise mode', 'L att.', 'R att.']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    header.append(th);
  }
  const body = table.createTBody();
  const cells = ['CH1','CH2','CH3','Noise'].map(label => {
    const row = body.insertRow();
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = label;
    row.append(th);
    return Array.from({length:4}, () => row.insertCell());
  });
  root.append(table);
  return {root, render(time, looping) {
    const regs = cursor.read(time, looping);
    if (!regs) return;
    const [right,left] = regs, clock = right[6] & 3;
    cells.forEach((row,ch) => {
      const period = ch < 3 ? left[ch*2] : clock === 3 ? 'Variable · ' + right[4] : 'CLK / ' + (512 << clock);
      const values = [period,ch < 3 ? '—' : right[6] & 4 ? 'White' : 'Periodic', left[2*ch+1], right[2*ch+1]];
      row.forEach((cell,i) => {
        const value = String(values[i]);
        if (cell.textContent !== value) cell.textContent = value;
      });
    });
  }};
}
