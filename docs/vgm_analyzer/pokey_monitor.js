import {createPokeyMonitor, applyPokeyWrite, describePokeyNotes} from './pokey_notes.js?v=pokey-vgm-1';

import {createStreamMonitorCursor} from './stream_monitor_cursor.js';
import {drawSampleWindow} from './sample_window.js';

const windowFrames = 4410;
export function createPokeyDacCursor(buffer, chipIndex) {
  const levels = new Uint8Array(4);
  const rings = Array.from({length:4}, () => new Float32Array(windowFrames));
  const dac = {writeRegister(register,value) {
    if (register < 8 && (register & 1)) levels[register >> 1] = value & 16 ? value & 15 : 0;
  }};
  const unused = {writeRegister() {}};
  return createStreamMonitorCursor(buffer,{
    targets:{resolveChip:(type,index) => type === 'pokey' && index === chipIndex ? dac : unused},
    reset() {levels.fill(0); for (const ring of rings) ring.fill(0);},
    advance(count,end) {
      const offset = (end-count) % windowFrames;
      const first = Math.min(count,windowFrames-offset);
      for (const [ch,ring] of rings.entries()) {
        const value = levels[ch]/15;
        ring.fill(value,offset,offset+first);
        if (first<count) ring.fill(value,0,count-first);
      }
    },
    snapshot:end => ({rings,end}),
  });
}

function mountDacWaves(root, rows, buffer, chipIndex) {
  const label = document.createElement('label'), toggle = document.createElement('input');
  toggle.type = 'checkbox';
  label.append(toggle,' Show volume-only DAC levels · last 100 ms (before mixer)');
  rows[0].before(label);
  const plots = rows.map((row,i) => {
    const plot = document.createElement('canvas');
    plot.width = 256; plot.height = 40; plot.style.maxWidth = '100%';
    plot.setAttribute('aria-label',`POKEY ${chipIndex+1} CH${i+1} volume-only DAC level`);
    plot.hidden = true; row.after(plot);
    return plot;
  });
  const status = document.createElement('small');
  label.after(status);
  let cursor, drawn;
  toggle.onchange = () => {
    cursor = toggle.checked ? createPokeyDacCursor(buffer,chipIndex) : null;
    drawn = undefined;
    status.textContent = '';
    for (const plot of plots) plot.hidden = true;
  };
  return {root, render(position,looping) {
    if (!cursor) return;
    const wave = cursor.read(Math.max(0,Math.floor(position)),looping);
    if (!wave) {
      status.textContent = ' Reading POKEY commands…';
      drawn = undefined;
      for (const plot of plots) plot.hidden = true;
      return;
    }
    if (drawn === wave.end) return;
    drawn = wave.end;
    status.textContent = '';
    plots.forEach((plot,i) => {
      drawSampleWindow(plot,wave.rings[i],wave.end);
      plot.hidden = false;
    });
  }};
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const hex = value => `$${value.toString(16).padStart(2, '0').toUpperCase()}`;
function noteName(midi) {
  const rounded = Math.round(midi);
  return `${NOTE_NAMES[((rounded % 12) + 12) % 12]}${Math.floor(rounded / 12) - 1}`;
}

// Writes update only the shadow; the analyzer's existing UI poll renders it.
// The monitor never reads hardware's unrelated read-only register bank, writes
// audio parameters, or creates its own animation/polling loop.
export function mountPokeyMonitor(root, {isMuted = () => false} = {}) {
  let header = {}, state = createPokeyMonitor(), sections = [];
  function rebuild() {
    root.replaceChildren();
    sections = state.chips.map((_, chipIndex) => {
      const section = document.createElement('section'); root.append(section);
      const title = document.createElement('h3'); section.append(title);
      const summary = document.createElement('p'); section.append(summary);
      const rows = Array.from({length: 4}, () => {
        const row = document.createElement('p'); section.append(row); return row;
      });
      title.textContent = state.chips.length > 1 ? `POKEY ${chipIndex + 1}` : 'POKEY';
      return {summary, rows};
    });
    const notice = document.createElement('p');
    notice.textContent = 'Written registers and nominal square-tone pitch only. Noise, high-pass filtering, joined helpers, two-tone and volume-only DAC have no inferred note. Static DAC levels are DC; timed sample writes are not transcribed. Song, score, MIDI and instrument exports are unavailable.';
    root.append(notice);
  }
  function render() {
    state.chips.forEach((chip, index) => {
      const control = chip.registers[8], skctl = chip.registers[15];
      sections[index].summary.textContent = `Clock: ${state.clock} Hz · AUDCTL ${hex(control)} · SKCTL ${hex(skctl)} · Base divider ${control & 1 ? 114 : 28} · Noise poly${control & 128 ? 9 : 17} · STIMER writes ${chip.stimerCount}`;
    });
    for (const ch of describePokeyNotes(state)) {
      const pitch = ch.midi === null ? '—' : `${noteName(ch.midi)} (${ch.frequency.toFixed(1)} Hz)`;
      const mode = ch.reason === 'Volume 0' || ch.reason === 'Timers stopped' ? `${ch.type} · ${ch.reason}` : ch.type;
      const helper = ch.helper ? ` · Joined CH${ch.channel + 2} timer helper` : ch.joined ? ' · 16-bit joined' : '';
      const filter = ch.filterClockFor === null ? '' : ` · Filter clock for CH${ch.filterClockFor + 1}`;
      sections[ch.chipIndex].rows[ch.channel].textContent = `CH${ch.channel + 1}${isMuted(ch.flatChannel) ? ' · Muted' : ''} · ${mode}${helper}${filter} · AUDF ${hex(ch.audf)} · AUDC ${hex(ch.audc)} · Volume ${ch.volume}/15 · Distortion ${ch.distortion} · Divisor ${ch.period} + ${ch.offset} × ${ch.divisor} · Pitch: ${pitch}`;
    }
  }
  rebuild(); render();
  return {
    mountDacWaves(section,buffer,index) {return mountDacWaves(section,sections[index].rows,buffer,index);},
    load(next) {header = next; state = createPokeyMonitor(header); rebuild(); render();},
    reset() {state = createPokeyMonitor(header); render();},
    write(register, value, chipIndex = 0) {return applyPokeyWrite(state, register, value, chipIndex);},
    render,
    describe() {return describePokeyNotes(state);},
    get state() {return state;},
  };
}
