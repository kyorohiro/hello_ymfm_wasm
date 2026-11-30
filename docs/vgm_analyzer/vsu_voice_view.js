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
  toggle.onchange = () => {
    subscribedChannel = -1;
    sync();
  };
  for (let i = 0; i < 6; i++) {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = 'CH' + (i + 1);
    button.setAttribute('aria-pressed', String(i === selected));
    button.onclick = () => {
      buttons.children[selected].setAttribute('aria-pressed', 'false');
      selected = i;
      button.setAttribute('aria-pressed', 'true');
      sync();
    };
    buttons.append(button);
  }
  document.addEventListener('visibilitychange', sync);
  return {show(next) {
    if (next && next !== track) {
      buttons.children[selected].setAttribute('aria-pressed', 'false');
      selected = 0;
      buttons.children[0].setAttribute('aria-pressed', 'true');
    }
    track = next;
    sync();
  }};
}

export function mountVsuNotes(root, noteName) {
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
    const next = document.hidden ? null : track;
    if (next === subscription) return;
    subscription?.watchNotes(null);
    subscription = next;
    render(null);
    next?.watchNotes(render);
  }
  document.addEventListener('visibilitychange', sync);
  return {show(next) {
    track = next;
    root.hidden = !next;
    sync();
  }};
}
