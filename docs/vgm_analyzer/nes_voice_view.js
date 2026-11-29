// SPDX-License-Identifier: BSD-3-Clause
import {createNesRegisterState} from '../synth-2a03/song_state.js';
import {fdsAddress} from '../js/fds_audio.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';

const voices = ['Pulse 1', 'Pulse 2', 'Triangle', 'Noise', 'DMC', 'FDS'];
const onOff = value => value ? 'On' : 'Off';

export function createNesVoiceCursor(buffer) {
  const parser = new Ym2612VGM(buffer, {logger:null});
  const clock = parser.header.nesApuClock;
  const hasFds = Boolean(clock & 0x80000000);
  const state = createNesRegisterState(clock & 0x3fffffff);
  let next = 0, last = -1, loopStart = -1, snapshot;
  let dirty = true, fdsIo;
  function reset() {
    parser.reset();
    state.reset();
    fdsIo = hasFds;
    if (hasFds) state.write(0x4023, 2);
    next = 0;
    loopStart = -1;
    dirty = true;
  }
  reset();
  return {hasFds, read(target, looping) {
    if (target < last) reset();
    last = target;
    for (let steps = 0; next <= target; steps++) {
      if (parser.ended) {
        if (!looping || loopStart < 0 || next <= loopStart) break;
        parser.position = parser.header.loopOffset;
        parser.ended = false;
      }
      if (steps >= 32768) return null;
      if (parser.hasLoop() && parser.position === parser.header.loopOffset) loopStart = next;
      const event = parser.step();
      if (event.type === 'wait') next += event.samples;
      if (event.type === 'nes-apu-write' && !event.chipIndex && (event.register < 32 || hasFds)) {
        const address = event.register < 32 ? 0x4000 + event.register : fdsAddress(event.register);
        if (address === 0x4023) fdsIo = Boolean(event.value & 2);
        else if (event.register >= 32 && !fdsIo) continue;
        state.write(address, event.value);
        dirty = true;
      }
    }
    if (dirty) {
      snapshot = state.snapshot(target);
      dirty = false;
    }
    return snapshot;
  }};
}

function fields(state, index) {
  const voice = state.channels[index], settings = voice.preset[voice.source];
  const rows = [];
  function add(label, value, ...indices) {
    rows.push([label, indices.every(i => state.knownRegisters[i]) ? String(value) : '—']);
  }
  const base = index * 4;
  if (index < 5) add('Channel enable', onOff(voice.enabled), 0x15);
  if (index < 3) {
    add('Timer', voice.period, base + 2, base + 3);
    add('Base pitch', voice.frequencyHz.toFixed(1) + ' Hz', base + 2, base + 3);
  }
  if (index < 2) {
    add('Duty', settings.duty * 100 + '%', base);
    const s = settings.sweep;
    add('Sweep', s.enabled ? (s.negate ? '−' : '+') + ' shift ' + s.shift + ' · period ' + s.period : 'Off', base + 1);
  }
  if (index < 2 || index === 3) {
    add(settings.envelope.enabled ? 'Envelope period' : 'Fixed volume', settings.envelope.period, base);
    add('Length halt / envelope loop', onOff(settings.lengthHalt), base);
  }
  if (index === 2) {
    add('Linear reload', settings.linearReload, base);
    add('Control flag', onOff(settings.control), base);
  }
  if (index === 3) {
    add('Noise period index', settings.period, 14);
    add('LFSR mode', settings.shortMode ? 'Short' : 'Long', 14);
  }
  if (index < 4) add('Length reload index', settings.lengthIndex, base + 3);
  if (index === 4) {
    add('Sample start', '$' + state.dmcSample.address.toString(16).toUpperCase(), 18);
    add('Sample length', state.dmcSample.length + ' bytes', 19);
    add('Rate index', settings.rate, 16);
    add('Loop', onOff(settings.loop), 16);
    add('DAC write', settings.level, 17);
  }
  if (index === 5) {
    add('Base pitch', voice.frequencyHz.toFixed(1) + ' Hz', 0x82, 0x83);
    add('Wave halt', onOff(state.registers[0x83] & 128), 0x83);
    add('Wave write', onOff(state.registers[0x89] & 128), 0x89);
    add(settings.envelope.enabled ? 'Envelope period' : 'Fixed gain', settings.envelope.period, 0x80);
    add('Modulation rate', settings.modulation.rate, 0x86, 0x87);
  }
  return rows;
}

export function mountNesVoiceView(root) {
  const group = document.createElement('div');
  group.className = 'fm-channels';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'NES voice');
  const details = document.createElement('dl');
  const wave = document.createElement('canvas');
  wave.width = 256; wave.height = 64;
  wave.setAttribute('aria-label', 'FDS Wave RAM');
  root.append(group, details, wave);
  let cursor, selected, shown, lastVoice;
  function display(state) {
    if (!state || (shown === state && selected === lastVoice)) return;
    shown = state;
    lastVoice = selected;
    const rows = fields(state, selected);
    if (details.children.length !== rows.length * 2) {
      details.replaceChildren(...rows.flatMap(() => [document.createElement('dt'), document.createElement('dd')]));
    }
    rows.flat().forEach((text, i) => {
      if (details.children[i].textContent !== text) details.children[i].textContent = text;
    });
    wave.hidden = selected !== 5;
    if (!wave.hidden) {
      const ctx = wave.getContext('2d');
      ctx.clearRect(0, 0, 256, 64);
      ctx.fillStyle = '#387642';
      state.channels[5].preset.fds.wave.forEach((v, i) => ctx.fillRect(i * 4, 63 - v, 4, 2));
    }
  }
  return {
    load(buffer) {
      cursor = buffer ? createNesVoiceCursor(buffer) : null;
      selected = 0;
      shown = null;
      group.replaceChildren();
      details.replaceChildren();
      wave.hidden = true;
      if (!cursor) return;
      voices.slice(0, cursor.hasFds ? 6 : 5).forEach((label, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.setAttribute('aria-pressed', String(i === selected));
        button.onclick = () => {
          group.children[selected].setAttribute('aria-pressed', 'false');
          selected = i;
          button.setAttribute('aria-pressed', 'true');
          display(shown);
        };
        group.append(button);
      });
    },
    render(position, loop) {
      if (!cursor) return;
      try { display(cursor.read(position, loop)); }
      catch (error) {
        this.load(null);
        details.textContent = 'NES register display unavailable · ' + error.message;
      }
    }
  };
}
