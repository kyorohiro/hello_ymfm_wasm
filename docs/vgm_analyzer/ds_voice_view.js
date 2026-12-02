// SPDX-License-Identifier: BSD-3-Clause
import {readNdsSample} from '../synth-nitro-ds/nds-sample.js';
import {encodeMonoSampleWav} from './vgm_wav.js';

function draw(canvas, wave, loopStart) {
  const ctx = canvas.getContext('2d'), {width,height} = canvas;
  ctx.clearRect(0,0,width,height);
  if (!wave) return;
  const {peaks, previewFrames} = wave;
  const columns = peaks.length / 2;
  ctx.strokeStyle = '#1d6665';
  ctx.beginPath();
  for (let i = 0; i < columns; i++) {
    const x = (i + 0.5) * width / columns;
    const y = sample => height / 2 - sample * (height / 2 - 2);
    if (!i) ctx.moveTo(x,y(peaks[0]));
    ctx.lineTo(x,y(peaks[i*2]));
    ctx.lineTo(x,y(peaks[i*2+1]));
  }
  ctx.stroke();
  if (loopStart != null && loopStart < previewFrames) {
    ctx.fillStyle = '#bb2519';
    ctx.fillRect(width * loopStart / previewFrames,0,2,height);
  }
}

function createDetail(index) {
  const detail = document.createElement('tr'), cell = detail.insertCell();
  cell.colSpan = 5;
  const canvas = document.createElement('canvas'), label = document.createElement('div');
  canvas.width = 512;
  canvas.height = 80;
  canvas.style.cssText = 'display:block;width:100%;max-width:512px;height:80px';
  canvas.setAttribute('aria-label','CH' + (index+1) + ' sample waveform');
  const save = document.createElement('button');
  save.type = 'button';
  save.textContent = 'Save sample WAV';
  save.disabled = true;
  let sample, mode, rate, address;
  save.onclick = () => {
    if (!sample || save.disabled) return;
    const {pcm} = readNdsSample(sample,rate,mode);
    const wav = encodeMonoSampleWav(pcm.length,Math.round(rate),i => pcm[i]);
    const url = URL.createObjectURL(new Blob([wav],{type:'audio/wav'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'nds-ch'+(index+1)+'-'+mode+'-'+address.toString(16)+'.wav';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  };
  cell.append(canvas,label,save);
  let description = '';
  function hold() {
    if (!description) return false;
    label.textContent = description + ' · Last captured';
    return true;
  }
  function show(wave, voice, status) {
    if (!wave && hold()) return;
    const start = wave && voice.loop ? wave.frameCount - voice.lengthWords * wave.framesPerWord : null;
    if (wave) {
      const range = wave.previewFrames < wave.frameCount ? ' · showing first '+wave.previewFrames : '';
      status = voice.format.toUpperCase()+' · '+wave.frameCount+' frames'+range+' · '+
        (start === null ? 'One-shot' : 'Loop start '+start+(start >= wave.previewFrames ? ' (outside preview)' : ''));
    }
    if (wave) description = status;
    draw(canvas,wave,start);
    label.textContent = status;
  }

  function setSample(bytes,voice,paused) {
    sample = bytes;
    mode = voice.mode;
    rate = voice.sampleRate;
    address = voice.sampleAddress;
    setPaused(paused);
  }
  function setPaused(paused) { save.disabled = !paused || !sample; }
  return {detail, show, hold, setSample, setPaused, setRate(value) { rate = value; }, get captured() { return Boolean(description); }};
}

export function mountDsVoices(panel, refresh) {
  const body = panel.querySelector('tbody');
  const overview = panel.querySelector('[data-all-waves]');
  let frozenOverview = false;
  overview.addEventListener('change', () => {
    frozenOverview = !overview.checked;
    selected = null;
    refresh();
  });
  let selected = null, lastTrack, busy = false;
  const rows = Array.from({length:16}, (_, index) => {
    const row = body.insertRow(), button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'CH' + (index+1);
    button.setAttribute('aria-expanded','false');
    row.insertCell().append(button);
    row.onclick = () => {
      if (overview.checked || frozenOverview) {
        frozenOverview = false;
        overview.checked = false;
        selected = index;
      } else selected = selected === index ? null : index;
      refresh();
    };
    return {row, button, cells:Array.from({length:4}, () => row.insertCell()), target:null, view:null};
  });

  function update(track) {
    const snapshot = track?.snapshot();
    const state = track?.read();
    const all = overview.checked;
    const reads = [];
    for (const [index, entry] of rows.entries()) {
      const {row, button, cells} = entry;
      if (track !== lastTrack) {
        entry.target = null;
        entry.view?.detail.remove();
        entry.view = null;
      }
      const voice = snapshot?.channels[index];
      const values = voice ? [voice.active ? 'On' : 'Off', voice.format, voice.volume, voice.pan] : ['—','—','—','—'];
      cells.forEach((cell,i) => { if (cell.textContent !== String(values[i])) cell.textContent = String(values[i]); });
      const follow = all ? voice?.active && voice.byteLength : !frozenOverview && index === selected;
      const expanded = Boolean(track && (follow || (all || frozenOverview) && entry.view?.captured));
      button.setAttribute('aria-expanded',String(expanded));
      if (!expanded) {
        entry.view?.detail.remove();
        entry.target = null;
        continue;
      }
      entry.view ??= createDetail(index);
      const {detail, show} = entry.view;
      entry.view.setPaused(state.canResume);
      if (row.nextElementSibling !== detail) row.after(detail);
      if (!follow) {
        entry.target = null;
        entry.view.hold();
        continue;
      }
      if (!voice?.byteLength || (!voice.active && !state.paused)) {
        entry.target = null;
        show(null,voice,!voice ? 'Waiting for channel data' : !voice.active ? 'Idle' : voice.format+' · No sample waveform');
        continue;
      }
      if (!(state.canPause || state.canResume)) continue;
      const key = [voice.mode,voice.sampleAddress,voice.byteLength,voice.loopStartWords,voice.lengthWords,voice.loop,state.paused].join('/');
      if (key !== entry.target?.key || snapshot.frame < entry.target.frame) {
        entry.target = {key, frame:-1};
        show(null,voice,'Reading sample…');
      }
      if (busy || entry.target.frame === snapshot.frame) continue;
      const request = entry.target;
      request.frame = snapshot.frame;
      reads.push(async () => {
        if (entry.target !== request || panel.hidden || document.hidden) return;
        await track.readWaveform(index,snapshot.frame,voice.mode,request.revision,true).then(result => {
          if (request !== entry.target) return;
          if (result.waveform) {
            request.revision = result.revision;
            entry.view.setSample(result.sample,voice,track.read().canResume);
            show(result.waveform,voice,'');
          } else if (result.revision != null && result.revision === request.revision) {
            entry.view.setRate(voice.sampleRate);
          } else if (result.unavailable) {
            request.revision = undefined;
            show(null,voice,'Sample unavailable at this position');
          }
        }).catch(() => {
          if (request === entry.target) show(null,voice,'Sample unavailable at this position');
        });
      });
    }
    if (reads.length) {
      busy = true;
      void (async () => {
        try {
          for (const read of reads) await read();
        } finally {
          busy = false;
          // Playback polls again on the transport clock. A paused selection has no clock.
          if (!panel.hidden && lastTrack?.read().paused) refresh();
        }
      })();
    }
    lastTrack = track;
  }
  return {update};
}
