// SPDX-License-Identifier: BSD-3-Clause
import {decodeCh5Settings, ch5StepMs} from '../synth-vsu/ch5.js';
import {decodeVsuEnvelope, envelopeStepMs} from '../synth-vsu/envelope.js';
import {vsuNoiseShiftRate, VSU_NOISE_PATTERN_LENGTHS, VSU_WAVE_LENGTH} from '../synth-vsu/vsu.js';

const pitchHz = frequency => 5000000 / VSU_WAVE_LENGTH / (2048 - frequency);

function drawPitch(graph, caption, history) {
  const ctx = graph.getContext('2d');
  ctx.clearRect(0, 0, graph.width, graph.height);
  let low = Infinity, high = -Infinity;
  for (const frequency of history) {
    if (frequency < 0) continue;
    low = Math.min(low, frequency);
    high = Math.max(high, frequency);
  }
  const label = low === Infinity ? 'CH5 idle' : low === high ? pitchHz(low).toFixed(1) + ' Hz' :
    pitchHz(low).toFixed(1) + ' – ' + pitchHz(high).toFixed(1) + ' Hz';
  caption.textContent = 'Last 492 ms · ' + label;
  if (low === Infinity) return;
  const base = Math.log2(pitchHz(low));
  const span = Math.log2(pitchHz(high)) - base;
  ctx.strokeStyle = '#387642';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  let connected = false, previousY = 0;
  history.forEach((frequency, i) => {
    if (frequency < 0) { connected = false; return; }
    const x = i * (graph.width - 1) / (history.length - 1);
    const y = span ? 2 + (1 - (Math.log2(pitchHz(frequency)) - base) / span) * (graph.height - 4) : graph.height / 2;
    if (connected) ctx.lineTo(x, previousY);
    else ctx.moveTo(x, y);
    ctx.lineTo(x + 0.5, y);
    previousY = y;
    connected = true;
  });
  ctx.stroke();
}

export function mountVsuVoiceView(root) {
  const buttons = root.querySelector('[role="group"]');
  const fields = root.querySelector('dl'), wave = root.querySelector('canvas'), status = root.querySelector('p');
  const controls = root.querySelector('[data-pitch-controls]');
  const toggle = controls.querySelector('input'), figure = controls.querySelector('figure');
  const graph = figure.querySelector('canvas'), caption = figure.querySelector('figcaption');
  let track = null, selected = 0, subscribed = null, subscribedChannel = -1;
  function render(voice) {
    controls.hidden = selected !== 4;
    figure.hidden = !toggle.checked || !voice?.pitchHistory;
    if (!figure.hidden) drawPitch(graph, caption, voice.pitchHistory);
    fields.hidden = !voice;
    wave.hidden = !voice?.wave;
    status.hidden = !!voice;
    if (!voice) return;
    const env = decodeVsuEnvelope(voice.ev0, voice.ev1);
    const rows = [
      ['Voice', voice.active ? 'Active' : 'Idle'], ['Volume L / R', voice.left + ' / ' + voice.right],
      ['Frequency register', voice.frequency], ['Envelope · initial / current', env.initial + ' / ' + voice.currentEnvelope],
      ['Envelope step', env.enabled ? env.direction + ' · ' + envelopeStepMs(env).toFixed(2) + ' ms' + (env.repeat ? ' · repeat' : '') : 'Off']
    ];
    if (selected === 5) {
      const tap = voice.ev1 >> 4 & 7;
      rows.push(['Noise tap', tap], ['Pattern length', VSU_NOISE_PATTERN_LENGTHS[tap]],
        ['Shift rate', vsuNoiseShiftRate(voice.frequency).toFixed(1) + ' Hz']);
    } else {
      rows.push(['Working pitch', pitchHz(voice.workingFrequency).toFixed(1) + ' Hz'],
        ['Wave RAM bank', voice.waveBank ?? '—']);
      if (selected === 4) {
        const ch5 = decodeCh5Settings(voice.ev1, voice.swp, voice.modulation);
        rows.push(['CH5 mode', ch5.mode]);
        if (ch5.mode !== 'off') rows.push(['Effect step', ch5.rate ? ch5StepMs(ch5).toFixed(2) + ' ms' : 'Stopped']);
        if (ch5.mode === 'sweep') rows.push(['Sweep', ch5.direction + ' · shift ' + ch5.shift]);
        if (ch5.mode === 'modulation') rows.push(['Modulation repeat', ch5.repeat ? 'On' : 'Off'],
          ['Modulation RAM', ch5.modulation.join(' ')]);
      }
    }
    if (fields.childElementCount !== 2 * rows.length) {
      fields.replaceChildren(...rows.flatMap(() => [document.createElement('dt'), document.createElement('dd')]));
    }
    rows.flat().forEach((value, i) => {
      if (fields.children[i].textContent !== String(value)) fields.children[i].textContent = value;
    });
    if (voice.wave) {
      const ctx = wave.getContext('2d'), step = wave.width / voice.wave.length;
      ctx.clearRect(0, 0, wave.width, wave.height);
      ctx.strokeStyle = '#387642'; ctx.lineWidth = 2; ctx.beginPath();
      voice.wave.forEach((sample, i) => {
        const y = 1 + (63 - sample) * (wave.height - 2) / 63;
        if (i === 0) ctx.moveTo(0, y);
        else ctx.lineTo(i * step, y);
        ctx.lineTo((i + 1) * step, y);
      });
      ctx.stroke();
    }
  }
  function sync() {
    const next = root.hidden || document.hidden ? null : track;
    if (subscribed === next && subscribedChannel === selected) return;
    if (subscribed !== next) subscribed?.watchVoice(null);
    subscribed = next;
    subscribedChannel = selected;
    render(null);
    next?.watchVoice(selected, render, selected === 4 && toggle.checked);
  }
  function select(channel) {
    buttons.children[selected].setAttribute('aria-pressed', 'false');
    selected = channel;
    buttons.children[selected].setAttribute('aria-pressed', 'true');
    sync();
  }
  toggle.onchange = () => {
    subscribedChannel = -1;
    sync();
  };
  for (let i = 0; i < 6; i++) {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = 'CH' + (i + 1);
    button.setAttribute('aria-pressed', String(i === selected));
    button.onclick = () => select(i);
    buttons.append(button);
  }
  document.addEventListener('visibilitychange', sync);
  return {select, show(next) {
    if (next && next !== track) {
      buttons.children[selected].setAttribute('aria-pressed', 'false');
      selected = 0;
      buttons.children[0].setAttribute('aria-pressed', 'true');
    }
    track = next;
    sync();
  }};
}

function drawSongTimeline(canvas, {columns, min, max, attacks}) {
  canvas.width = columns;
  const ctx = canvas.getContext('2d');
  for (let ch = 0; ch < 6; ch++) {
    const offset = ch * columns, top = ch * 40;
    ctx.fillStyle = ch % 2 ? '#f5ede2' : '#fcf8f1';
    ctx.fillRect(0, top, columns, 40);
    const lo = Math.min(...min.subarray(offset, offset + columns));
    const hi = Math.max(...max.subarray(offset, offset + columns));
    if (hi < 0) continue;
    const base = Math.log2(pitchHz(lo)), span = Math.log2(pitchHz(hi)) - base;
    const y = pitch => span ? top + 31 - 24 * (Math.log2(pitchHz(pitch)) - base) / span : top + 18;
    for (let x = 0; x < columns; x++) {
      const i = offset + x;
      if (max[i] < 0) continue;
      ctx.fillStyle = '#bfdaca';
      ctx.fillRect(x, top + 5, 1, 30);
      ctx.fillStyle = ch === 5 ? '#78609c' : '#246042';
      const high = y(max[i]);
      ctx.fillRect(x, high, 1, Math.max(2, y(min[i]) - high + 1));
      if (attacks[i]) ctx.fillRect(x, top + 5, 1, 30);
    }
  }
}

export function mountVsuNotes(root, noteName, inspectVoice) {
  const grid = root.querySelector('.noteish-grid');
  const cards = Array.from({length:6}, (_, i) => {
    const card = document.createElement('div'), title = document.createElement('div');
    const note = document.createElement('strong'), hz = document.createElement('div');
    card.className = 'noteish-card';
    title.className = 'noteish-title';
    title.textContent = 'CH' + (i + 1);
    note.className = 'noteish-note';
    hz.className = 'noteish-meta';
    card.append(title, note, hz);
    grid.append(card);
    return {card, note, hz};
  });
  let track = null, subscription = null;
  let mode = 'live', worker = null, loaded = null;
  const cache = new WeakMap();
  const live = root.querySelector('[data-vsu-live]'), song = root.querySelector('[data-vsu-song]');
  const area = song.querySelector('[data-chart-area]'), status = song.querySelector('[data-chart-status]');
  const canvas = area.querySelector('canvas'), slider = area.querySelector('input');
  const marker = area.querySelector('[data-chart-cursor]'), time = song.querySelector('[data-chart-time]');
  const buttons = root.querySelectorAll('[data-vsu-view]');
  const selectedChannels = new WeakMap();
  const channels = area.querySelector('.vsu-timeline-channels');
  const highlight = area.querySelector('[data-selected-row]');
  const inspect = song.querySelector('[data-inspect-voice]');
  function selectRow(channel) {
    selectedChannels.set(track, channel);
    Array.from(channels.children).forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === channel));
    });
    highlight.style.top = channel * 40 + 'px';
    inspect.textContent = 'Open CH' + (channel + 1) + ' in SoundChip';
  }
  for (let i = 0; i < 6; i++) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'CH' + (i + 1);
    button.onclick = () => selectRow(i);
    channels.append(button);
  }
  inspect.onclick = () => inspectVoice(selectedChannels.get(track));
  let dragging = false;
  function position(seconds) {
    if (mode !== 'song' || !track || area.hidden) return;
    const tick = Math.round(seconds * 44100);
    if (!dragging) {
      slider.value = tick;
      slider.setAttribute('aria-valuetext', seconds.toFixed(2) + ' seconds');
    }
    marker.style.left = (100 * tick / track.timelinePlan.durationTicks) + '%';
    time.textContent = seconds.toFixed(2) + ' / ' + (track.timelinePlan.durationTicks / 44100).toFixed(2) + ' s';
  }
  function closeWorker() {
    worker?.terminate();
    worker = null;
  }
  function showChart(chart) {
    drawSongTimeline(canvas, chart);
    selectRow(selectedChannels.get(track) ?? 0);
    area.hidden = false;
    slider.max = track.timelinePlan.durationTicks - 1;
    status.textContent = 'Select a time to pause. Shaded bars show open gates; lines show pitch within each channel.';
    position(track.read().positionSeconds);
  }
  function syncChart(next) {
    if (loaded === next) return;
    closeWorker();
    loaded = next;
    area.hidden = true;
    time.textContent = '';
    if (!next) return;
    if (cache.has(next)) { showChart(cache.get(next)); return; }
    status.textContent = 'Analyzing VSU timeline…';
    worker = new Worker(new URL('./vsu_song_worker.js', import.meta.url), {type:'module'});
    function fail(message) {
      if (loaded !== next) return;
      closeWorker();
      status.textContent = message;
    }
    worker.onerror = event => fail(event.message || 'VSU timeline analysis failed.');
    worker.onmessage = ({data}) => {
      if (loaded !== next) return;
      if (data.error) { fail(data.error); return; }
      if (!data.chart) {
        status.textContent = 'Analyzing VSU timeline… ' + Math.floor(data.progress * 100) + '%';
        return;
      }
      closeWorker();
      cache.set(next, data.chart);
      showChart(data.chart);
    };
    worker.postMessage(next.timelinePlan);
  }
  async function seekAt(tick) {
    const target = track;
    const bounded = Math.max(0, Math.min(target.timelinePlan.durationTicks - 1, tick));
    try { await target.seek(bounded / 44100, {paused:true}); }
    catch (error) {
      if (track === target && error.name !== 'AbortError') status.textContent = error.message;
    }
  }
  canvas.onclick = event => {
    const box = canvas.getBoundingClientRect();
    selectRow(Math.max(0, Math.min(5, Math.floor((event.clientY - box.top) * 6 / box.height))));
    void seekAt(Math.floor((event.clientX - box.left) / box.width * track.timelinePlan.durationTicks));
  };
  slider.onpointerdown = () => { dragging = true; };
  slider.onpointerup = slider.onpointercancel = slider.onblur = () => { dragging = false; };
  slider.onchange = () => void seekAt(Number(slider.value));
  for (const button of buttons) button.onclick = () => {
    mode = button.dataset.vsuView;
    sync();
  };
  function render(states) {
    cards.forEach(({card, note, hz}, i) => {
      const state = states?.[i], active = Boolean(state?.active);
      const frequency = active && i < 5 ? pitchHz(state.pitch) : null;
      const label = frequency ? noteName(69 + 12 * Math.log2(frequency / 440)) : active ? 'Noise' : '—';
      const detail = frequency ? frequency.toFixed(1) + ' Hz' : '';
      if (note.textContent !== label) note.textContent = label;
      if (hz.textContent !== detail) hz.textContent = detail;
      card.classList.toggle('is-key-on', active);
    });
  }
  function sync() {
    live.hidden = mode !== 'live';
    song.hidden = mode !== 'song';
    for (const button of buttons) {
      const selected = button.dataset.vsuView === mode;
      button.setAttribute('aria-pressed', String(selected));
      button.classList.toggle('is-active', selected);
    }
    syncChart(!document.hidden && mode === 'song' ? track : null);
    const next = document.hidden || mode !== 'live' ? null : track;
    if (next === subscription) return;
    subscription?.watchNotes(null);
    subscription = next;
    render(null);
    next?.watchNotes(render);
  }
  document.addEventListener('visibilitychange', sync);
  return {position, show(next) {
    track = next;
    root.hidden = !next;
    sync();
  }};
}
