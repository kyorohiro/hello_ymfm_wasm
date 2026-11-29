// SPDX-License-Identifier: BSD-3-Clause
import {decodeCh5Settings, ch5StepMs} from '../synth-vsu/ch5.js';
import {decodeVsuEnvelope, envelopeStepMs} from '../synth-vsu/envelope.js';
import {vsuNoiseShiftRate, VSU_NOISE_PATTERN_LENGTHS, VSU_WAVE_LENGTH} from '../synth-vsu/vsu.js';

export function mountVsuVoiceView(root) {
  const buttons = root.querySelector('[role="group"]');
  const fields = root.querySelector('dl'), wave = root.querySelector('canvas'), status = root.querySelector('p');
  let track = null, selected = 0, subscribed = null, subscribedChannel = -1;
  function render(voice) {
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
      rows.push(['Working pitch', (5000000 / VSU_WAVE_LENGTH / (2048 - voice.workingFrequency)).toFixed(1) + ' Hz'],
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
    next?.watchVoice(selected, render);
  }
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
