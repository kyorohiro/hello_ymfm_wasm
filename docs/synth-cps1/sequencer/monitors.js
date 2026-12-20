// SPDX-License-Identifier: BSD-3-Clause
import {Ym2151VoiceInspector} from '../../js/playground_ym2151_inspector.js';

const hex = value => '$'+value.toString(16).toUpperCase().padStart(2,'0');

function updateRows(panel, rows) {
  const body = panel.querySelector('tbody');
  rows.forEach((values,index) => {
    const row = body.rows[index] ?? body.insertRow();
    values.forEach((value,column) => {
      const cell = row.cells[column] ?? row.insertCell();
      const text = String(value ?? '—');
      if (cell.textContent !== text) cell.textContent = text;
    });
    row.classList.toggle('sounding',values[1] === 'On');
  });
}

export function createMonitors($, showLine) {
  const fm = $('seqFmMonitor'), pcm = $('seqPcmMonitor'), log = $('seqWrites');
  const inspector = new Ym2151VoiceInspector();
  const history = [];
  let tracks = {}, voices = [];
  const pitched = new Set(), routed = new Set();
  function renderFm() {
    if (fm.hidden) return;
    const {channels,lfo} = inspector.read();
    const wave = ['Saw','Square','Triangle','Noise'][lfo.waveform];
    const label = 'Shared LFO · '+wave+' · Rate '+hex(lfo.frequency)+' · PMD '+lfo.pmDepth+' · AMD '+lfo.amDepth;
    if ($('seqLfo').textContent !== label) $('seqLfo').textContent = label;
    updateRows(fm, channels.map(({channel,active,keyCode,keyFraction,pan,algorithm,pms,ams,operators}) => {
      const slot = 'FM'+(channel+1), state = tracks[slot];
      const route = (pan.left ? 'L' : '') + (pan.right ? 'R' : '');
      return [slot, active ? 'On' : 'Off', state?.instrument,
        pitched.has(channel) ? hex(keyCode)+' / '+hex(keyFraction << 2) : null, state?.volume,
        routed.has(channel) ? route || 'Mute' : null, routed.has(channel) ? algorithm : null, pms+' / '+ams,
        operators.map((op,i)=>op.am ? i+1 : '–').join(''), routed.has(channel) ? operators.map(op=>op.tl).join(' / ') : null];
    }));
  }
  function renderPcm() {
    if (pcm.hidden) return;
    updateRows(pcm, Array.from({length:4},(_,i)=>{
      const voice = voices[i];
      return [i+1, voice?.playing ? 'On' : 'Idle', voice?.sample, voice?.attenuation,
        voice?.count ? voice.cursor+' / '+voice.count : null];
    }));
  }
  function renderLog() {
    if (log.hidden && history.length) return;
    const body = log.querySelector('tbody');
    body.replaceChildren();
    for (const {tick,timeMs,slot,line,bytes} of history.slice().reverse()) {
      const row = body.insertRow();
      const tickCell = row.insertCell();
      tickCell.textContent = tick ?? '—';
      if (Number.isFinite(timeMs)) tickCell.title = 'Preview time · '+timeMs+' ms';
      row.insertCell().textContent = slot;
      const cell = row.insertCell();
      if (line) {
        const link = document.createElement('button');
        link.textContent = line;
        link.onclick = () => showLine(line,true,slot);
        cell.append(link);
      } else cell.textContent = '—';
      row.insertCell().textContent = bytes;
    }
  }
  return {
    refresh() { renderFm(); renderPcm(); renderLog(); },
    record(tick, state, groups) {
      tracks = state.tracks;
      for (const {slot,line,writes,commands,timeMs,tick:eventTick=tick} of groups) {
        for (const {register,value} of writes) {
          inspector.observeWrite(register,value);
          if (register >= 0x20 && register < 0x28) routed.add(register - 0x20);
          if (register >= 0x28 && register < 0x30) pitched.add(register - 0x28);
        }
        const bytes = writes.length ? writes.map(w=>hex(w.register)+'←'+hex(w.value)) : commands.map(hex);
        history.push({tick:eventTick,timeMs,slot,line,bytes:bytes.join(' ')});
      }
      history.splice(0,Math.max(0,history.length-64));
      renderFm();
      if (groups.length) renderLog();
    },
    positions(snapshot) {
      voices = snapshot;
      renderPcm();
    },
    silence(keepPcm=false) {
      inspector.keyMasks.fill(0);
      if(!keepPcm) voices = [];
      renderFm();
      renderPcm();
    },
    reset() {
      tracks = {};
      inspector.reset();
      pitched.clear();
      routed.clear();
      history.length = 0;
      renderLog();
      renderFm();
    }
  };
}
