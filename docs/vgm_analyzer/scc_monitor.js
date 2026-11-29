// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {createSccMonitor, applySccWrite} from './scc_notes.js';

export function createSccCursor(buffer) {
  let state;
  const cursor = createPcmMonitorCursor(buffer, header => {
    state = createSccMonitor(Boolean(header.k051649Clock & 0x80000000));
  }, event => {
    if (event.type === 'k051649-write' && event.chipIndex === 0)
      applySccWrite(state, event.port, event.register, event.value);
  });
  return {seek: cursor.seek, get state() { return state; }};
}

export function mountSccMonitor(root, buffer) {
  const cursor = createSccCursor(buffer);
  root.className = 'scc-monitor';
  root.innerHTML = '<table><thead><tr><th>CH</th><th>Wave RAM · 32 samples</th><th>Period</th><th>Volume</th><th>Key</th></tr></thead><tbody></tbody></table><p hidden></p>';
  const table = root.querySelector('table');
  const status = root.querySelector('p');
  const rows = cursor.state.channels.map((_, i) => {
    const row = table.tBodies[0].insertRow();
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = 'CH' + (i + 1);
    row.append(name);
    const wave = row.insertCell();
    wave.innerHTML = '<svg viewBox="0 0 256 64" preserveAspectRatio="none" aria-hidden="true"><path d="M0 32H256" stroke="#888"/><path fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>';
    const path = wave.querySelector('path:last-child');
    const period = row.insertCell(), volume = row.insertCell(), key = row.insertCell();
    return {path, period, volume, key, previousWave: null};
  });
  if (!cursor.state.plus) table.createCaption().textContent = 'CH4 and CH5 share wave RAM.';
  let failed = false;
  return {root, render(position, looping) {
    if (failed) return;
    try {
      const ready = cursor.seek(Math.max(0, Math.floor(position)), looping);
      table.hidden = !ready;
      status.hidden = ready;
      if (!ready) { status.textContent = 'Reading SCC commands…'; return; }
      cursor.state.channels.forEach((ch, i) => {
        const row = rows[i];
        for (const [cell, value] of [[row.period, String(ch.period)], [row.volume, String(ch.volume)], [row.key, ch.key ? 'On' : 'Off']]) {
          if (cell.textContent !== value) cell.textContent = value;
        }
        if (row.previousWave && ch.wave.every((v, j) => v === row.previousWave[j])) return;
        let shape = '';
        ch.wave.forEach((v, j) => {
          const y = 32 - (v < 128 ? v : v - 256) * 0.24;
          shape += (j ? 'V' : 'M0 ') + y + 'h8';
        });
        row.path.setAttribute('d', shape);
        row.previousWave = ch.wave.slice();
      });
    } catch (error) {
      failed = true;
      table.hidden = true;
      status.hidden = false;
      status.textContent = error.message;
    }
  }};
}
