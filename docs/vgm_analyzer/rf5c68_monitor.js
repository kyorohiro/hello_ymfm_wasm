// SPDX-License-Identifier: BSD-3-Clause
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {drawWave} from '../synth-cps1/sample-view.js';
import {createRf5c164Monitor,applyRf5c164Write,describeRf5c164Monitor} from './rf5c164_monitor.js';

// Replay the chip writes up to the audible sample. Keep one RAM image even for
// tracks that repeatedly upload different instruments to the same address.
export function createRf5c68Cursor(buffer) {
  let parser, state, ram, present, next, loopStart, lastTarget, revision = 0;
  function reset() {
    parser = new Ym2612VGM(buffer,{logger:null});
    state = createRf5c164Monitor();
    ram = new Uint8Array(65536);
    present = new Uint8Array(65536);
    next = 0; loopStart = -1; lastTarget = -1; revision++;
  }
  reset();
  return {
    get state() {return state;}, get revision() {return revision;},
    seek(target,looping=false,budget=32768) {
      if (target < lastTarget) reset();
      lastTarget = target;
      while (next <= target) {
        if (parser.ended) {
          if (!looping || loopStart < 0 || next <= loopStart) break;
          parser.position = parser.header.loopOffset; parser.ended = false;
        }
        if (budget-- <= 0) return false;
        if (parser.hasLoop() && parser.position === parser.header.loopOffset) loopStart = next;
        const event = parser.step();
        if (event.type === 'wait') next += event.samples;
        else if (!event.chipIndex && event.type === 'rf5c68-write') {
          applyRf5c164Write(state,event.register,event.value,next,parser.position);
        } else if (!event.chipIndex && (event.type === 'rf5c68-data' || event.type === 'rf5c68-memory-write')) {
          const offset = (state.ramBank << 12) | event.offset;
          const bytes = event.data ?? Uint8Array.of(event.value);
          ram.set(bytes,offset); present.fill(1,offset,offset+bytes.length); revision++;
        }
      }
      return true;
    },
    waveform(start,width) {
      let length = 0;
      while (length < ram.length) {
        const address = (start+length) & 65535;
        if (!present[address] || ram[address] === 255) break;
        length++;
      }
      const columns = Math.min(width,length);
      const min = new Float32Array(columns).fill(1), max = new Float32Array(columns).fill(-1);
      for (let i=0;i<length;i++) {
        const byte = ram[(start+i) & 65535], sample = (byte & 128 ? byte & 127 : -byte)/128;
        const col = Math.floor(i*columns/length);
        min[col] = Math.min(min[col],sample); max[col] = Math.max(max[col],sample);
      }
      return {min,max,length};
    }
  };
}

export function mountRf5c68Monitor(root) {
  root.innerHTML = '<div class="fm-channels" role="group" aria-label="Inspect RF5C68 channel"></div><p></p><canvas width="640" height="96" style="max-width:100%" aria-label="Wave RAM from sample start"></canvas><small></small>';
  const group = root.querySelector('div'), info = root.querySelector('p');
  const canvas = root.querySelector('canvas'), caption = root.querySelector('small');
  let cursor, selected = 0, waveKey, ready = false;
  const buttons = Array.from({length:8},(_,i) => {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = 'CH'+(i+1);
    button.onclick = () => {selected = i; if (ready) display();};
    group.append(button); return button;
  });
  const hex = n => '0x'+n.toString(16).toUpperCase().padStart(4,'0');
  function display() {
    const state = cursor.state, channels = describeRf5c164Monitor(state,true,0,false).channels;
    buttons.forEach((b,i) => {
      b.setAttribute('aria-pressed',String(i === selected));
      b.classList.toggle('is-key-on',state.enabled && channels[i].enabled);
    });
    const ch = channels[selected];
    const text = 'Volume '+ch.volume+' · Pan L/R '+ch.panLeft+'/'+ch.panRight+' · Step '+ch.step+
      ' · Start '+hex(ch.startAddress)+' · Loop '+hex(ch.loopAddress);
    if (info.textContent !== text) info.textContent = text;
    const key = ch.startAddress+'-'+cursor.revision;
    if (waveKey === key) return;
    waveKey = key;
    const wave = cursor.waveform(ch.startAddress,canvas.width);
    drawWave(canvas,wave.min,wave.max);
    caption.textContent = wave.length ? 'Wave RAM · '+wave.length+' bytes from '+hex(ch.startAddress) : 'No sample bytes before the loop marker or unwritten RAM.';
  }
  return {
    load(buffer) {cursor = buffer ? createRf5c68Cursor(buffer) : null; selected = 0; waveKey = null; ready = false;},
    render(position,looping) {
      if (!cursor) return;
      try {
        ready = cursor.seek(Math.max(0,Math.floor(position)),looping);
        if (ready) {canvas.hidden = false; display();}
        else {info.textContent = 'Reading RF5C68 commands…'; canvas.hidden = true; caption.textContent = ''; waveKey = null;}
      } catch (error) {cursor = null; ready = false; info.textContent = error.message; canvas.hidden = true; caption.textContent = '';}
    }
  };
}
