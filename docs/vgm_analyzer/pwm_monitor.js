// SPDX-License-Identifier: BSD-3-Clause
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';
import {mountRegisterReadout} from './register_readout.js';
import {PWM32X} from '../js/pwm32x.js';

const windowFrames = 4410;

export function createPwmCursor(buffer, showWave = false) {
  let chip, wave;
  let state;
  function writeRegister(register, value) {
    if (chip && register >= 0 && register <= 4) {
      const applied = register === 0 && value === 0x300 && state.legacyMono ? 0x305 : value;
      chip.writeRegister(register, applied);
    }
    if (register === 0) state.control = value;
    else if (register === 1) state.cycle = value & 4095;
    else if (register >= 2 && register <= 4) state.pulses[register-2] = value & 4095;
  }
  const unusedStream = {writeRegister() {}};
  return createStreamMonitorCursor(buffer, {
    reset(header, parser) {
      state = {clock:header.pwmClock & 0x3fffffff, control:0, cycle:0, pulses:[null,null,null]};
      if (showWave) {
        chip = new PWM32X({clock:state.clock, sampleRate:44100, outputMode:'duty', gain:1});
        wave = {left:new Float32Array(windowFrames), right:new Float32Array(windowFrames), end:0};
      }
      if (parser.usesLegacyPwmMonoRouting()) state.legacyMono = true;
    },
    targets:{pwm:{writeRegister}, resolveChip() {return unusedStream;}},
    onEvent(event) {
      if (event.type === 'pwm-write') writeRegister(event.register,event.value);
    },
    advance(frames,time) {
      if (!chip) return;
      const pcm = chip.generateStereo(frames);
      const offset = (time-frames) % windowFrames;
      const first = Math.min(frames, windowFrames-offset);
      for (const side of ['left','right']) {
        wave[side].set(pcm[side].subarray(0,first),offset);
        if (first < frames) wave[side].set(pcm[side].subarray(first));
      }
      wave.end = time;
    },
    snapshot() {return showWave ? wave : state;},
  });
}

export function mountPwmMonitor(root, buffer) {
  root.className = 'pwm-monitor';
  const hex = value => value === null ? '—' : '0x'+value.toString(16).toUpperCase().padStart(3,'0');
  const readout = mountRegisterReadout(root, '32X PWM', createPwmCursor(buffer),
    ['Control','Cycle register','Timer rate','Left FIFO routes to','Right FIFO routes to',
      'Last left write','Last right write','Last mono write'], ({clock, control, cycle, pulses, legacyMono}) => {
      const period = (cycle || 4095)-1;
      const fallback = legacyMono && control === 0x300;
      const rate = period && ((control & 15) || fallback) ? (clock/period).toLocaleString('en-US',{maximumFractionDigits:1})+' Hz' : 'Stopped';
      return [hex(control),hex(cycle),rate,fallback ? 'Left (VGM compatibility)' : ['Off','Left','Right','Reserved'][control & 3],
        fallback ? 'Right (VGM compatibility)' : ['Off','Right','Left','Reserved'][(control >> 2) & 3],...pulses.map(hex)];
    });

  const details = document.createElement('details');
  details.innerHTML = '<summary>Show stereo PWM waveforms · last 100 ms</summary>';
  root.append(details);
  const plots = ['Left','Right'].map(side => {
    const row = document.createElement('div'), plot = document.createElement('canvas');
    plot.width = 384; plot.height = 48; plot.style.maxWidth = '100%';
    plot.setAttribute('aria-label',side+' PWM waveform');
    row.append(side, document.createElement('br'), plot); details.append(row);
    return plot;
  });
  const status = document.createElement('small');
  details.append(status);
  let cursor, drawnTime;
  details.ontoggle = () => {
    if (!details.open) {cursor = undefined; drawnTime = undefined;}
  };
  return {root, render(position,looping) {
    readout.render(position,looping);
    if (!details.open) return;
    cursor ??= createPwmCursor(buffer,true);
    const wave = cursor.read(Math.max(0,Math.floor(position)),looping);
    if (!wave) {
      status.textContent = 'Reading PWM commands…';
      for (const plot of plots) plot.hidden = true;
      drawnTime = undefined;
      return;
    }
    if (drawnTime === wave.end) return;
    drawnTime = wave.end;
    status.textContent = '';
    plots.forEach((plot,i) => {
      plot.hidden = false;
      drawPwmWindow(plot,i ? wave.right : wave.left,wave.end);
    });
  }};
}

function drawPwmWindow(plot,ring,end) {
  const ctx = plot.getContext('2d'), mid = plot.height/2;
  ctx.fillStyle = '#10191a'; ctx.fillRect(0,0,plot.width,plot.height);
  ctx.fillStyle = '#345248'; ctx.fillRect(0,mid,plot.width,1);
  ctx.fillStyle = '#a5df69';
  const y = value => Math.floor(mid-Math.max(-1,Math.min(1,value))*(mid-1));
  let frame = 0;
  for (let x=0; x<plot.width; x++) {
    const next = Math.floor((x+1)*windowFrames/plot.width);
    let lo = Infinity, hi = -Infinity;
    for (; frame<next; frame++) {
      const value = ring[(end+frame)%windowFrames];
      lo = Math.min(lo,value); hi = Math.max(hi,value);
    }
    ctx.fillRect(x,y(hi),1,Math.max(1,y(lo)-y(hi)));
  }
}
