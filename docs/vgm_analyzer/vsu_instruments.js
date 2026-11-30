// SPDX-License-Identifier: BSD-3-Clause
import {extractVsuVgmPresets, vsuPresetFile, MAX_VSU_VGM_PRESETS, VSU_VGM_PRESET_SCAN_TICKS} from '../synth-vsu/vgm-presets.js';

import {createStoredZipBytes} from './stored_zip.js';

function wavePreview(samples) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 32;
  canvas.setAttribute('aria-label', '32-sample Wave RAM');
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#246042';
  ctx.beginPath();
  samples.forEach((sample, i) => {
    const y = 1 + (63 - sample) * 30 / 63;
    if (i === 0) ctx.moveTo(0, y);
    else ctx.lineTo(i * 4, y);
    ctx.lineTo((i + 1) * 4, y);
  });
  ctx.stroke();
  return canvas;
}

export function mountVsuInstruments(root, inspectVoice, exportButton, exportMessage) {
  const body = root.querySelector('tbody'), status = root.querySelector('[role=status]');
  const table = root.querySelector('table');
  const cache = new WeakMap();
  let current = null, request = null, selection = 0;

  function render(track, presets) {
    const limited = presets.length === MAX_VSU_VGM_PRESETS || track.timelinePlan.durationTicks > VSU_VGM_PRESET_SCAN_TICKS;
    status.textContent = (presets.length ? presets.length + ' instruments' : 'No audible instrument triggers found') +
      (limited ? ' · Scan limit: first 15 minutes or 512 instruments' : '');
    table.hidden = !presets.length;
    const rows = presets.map(({channel, patch, firstTick, waveBank}) => {
      const row = document.createElement('tr');
      const voice = patch.channels[channel], env = voice.envelope;
      row.insertCell().textContent = 'CH' + (channel + 1);
      const preview = row.insertCell();
      if (voice.wave === null) {
        preview.textContent = 'Noise · tap ' + patch.noiseTap + ' · Freq ' + patch.noise.frequency +
          (patch.noise.interval === null ? '' : ' · Interval ' + patch.noise.interval);
      } else {
        preview.append(wavePreview(patch.banks[voice.wave]), ' Bank ' + waveBank);
        if (channel === 4 && patch.ch5.mode !== 'off') preview.append(' · ' + patch.ch5.mode);
      }
      row.insertCell().textContent = env.enabled ? env.initial + ' · ' + env.direction + ' · rate ' + env.rate + (env.repeat ? ' · repeat' : '') : String(env.initial);
      row.insertCell().textContent = voice.left + ' / ' + voice.right;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = (firstTick / 44100).toFixed(3) + ' s';
      button.setAttribute('aria-label', 'Inspect CH' + (channel + 1) + ' at ' + button.textContent);
      button.onclick = async () => {
        const id = ++selection;
        try {
          await track.seek(firstTick / 44100, {paused:true});
          if (selection === id && current === track) inspectVoice(channel);
        } catch (error) {
          if (selection === id && current === track && error.name !== 'AbortError') status.textContent = error.message;
        }
      };
      row.insertCell().append(button);
      row.onclick = event => { if (!button.contains(event.target)) button.click(); };
      return row;
    });
    body.replaceChildren(...rows);
  }

  async function presetsFor(track, signal) {
    if (cache.has(track)) return cache.get(track);
    const presets = await extractVsuVgmPresets(track.timelinePlan, {signal});
    signal.throwIfAborted();
    cache.set(track, presets);
    return presets;
  }

  let exportTrack = null, exportRequest = null, filename = '';
  exportButton.onclick = async () => {
    if (!exportTrack || exportRequest) return;
    const controller = exportRequest = new AbortController();
    exportButton.disabled = true;
    exportMessage.textContent = 'Preparing VSU presets…';
    try {
      const presets = await presetsFor(exportTrack, controller.signal);
      controller.signal.throwIfAborted();
      if (!presets.length) {
        exportMessage.textContent = 'No audible instrument triggers found.';
        return;
      }
      const encoder = new TextEncoder();
      const files = presets.map(({channel, patch}, i) => {
        const {name, data} = vsuPresetFile(channel, patch, i);
        return {name, data:encoder.encode(data)};
      });
      const zip = new Blob([createStoredZipBytes(files, new Date())], {type:'application/zip'});
      const url = URL.createObjectURL(zip);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename + '_vsu_presets.zip';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      exportMessage.textContent = files.length + ' presets exported. Unzip and import the .vsu.json files in VSU Synth.';
    } catch (error) {
      if (!controller.signal.aborted) exportMessage.textContent = error.message;
    } finally {
      if (exportRequest === controller) {
        exportRequest = null;
        exportButton.disabled = !exportTrack;
      }
    }
  };
  return {setExportTrack(track, name) {
    exportRequest?.abort();
    exportRequest = null;
    exportTrack = track;
    exportButton.disabled = exportButton.hidden = !track;
    exportMessage.textContent = '';
    filename = (name || 'VSU').split(/[\\/]/).pop().replace(/\.vg[mz]$/i, '').replace(/[<>:"|?*]/g, '_') || 'VSU';
  }, async show(track) {
    root.hidden = !track;
    if (current === track) return;
    current = track;
    selection++;
    request?.abort();
    table.hidden = true;
    body.replaceChildren();
    if (!track) return;
    if (cache.has(track)) { render(track, cache.get(track)); return; }
    const controller = request = new AbortController();
    status.textContent = 'Finding VSU instruments…';
    try {
      const presets = await presetsFor(track, controller.signal);
      if (controller.signal.aborted) return;
      render(track, presets);
    } catch (error) {
      if (!controller.signal.aborted) status.textContent = error.message;
    }
  }};
}
