// SPDX-License-Identifier: BSD-3-Clause
import {createOki6258Registers, oki6258Divisor, lastOki6258Hit} from './oki6258_samples.js';
import {mountRegisterReadout} from './register_readout.js';
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';

import {Ym2612VGM} from '../js/ym2612vgm.js';
import {extractSamples} from './sample_core.js';
import {renderSamplePreview} from './sample_render.js';
import {drawWave} from '../synth-cps1/sample-view.js';

export function createOki6258Cursor(buffer,index=0) {
  let registers;
  const ignoreStream = {writeRegister() {}};
  const target={writeRegister(r,v){registers.write(r,v);}};
  return createStreamMonitorCursor(buffer, {
    reset(header) {
      registers = createOki6258Registers(header.okim6258Clock & 0x3fffffff, header.okim6258Flags);
    },
    // Direct commands for other chips need no targets. Timed stream writes
    // are dispatched separately by the parser as the cursor consumes waits.
    onEvent(event) {
      if (event.type === 'okim6258-write' && (event.chipIndex??0)===index) registers.write(event.register, event.value);
    },
    targets: {
      okim6258: index===0?target:ignoreStream,
      resolveChip(type,i) {return type==='okim6258' && i===index?target:ignoreStream;},
    },
    snapshot() {return registers.state;},
  });
}

export function mountOki6258Monitor(root, buffer, index=0, readCursor) {
  root.className = 'oki6258-monitor';
  const readout = mountRegisterReadout(root, 'OKIM6258', createOki6258Cursor(buffer,index),
    ['Playback command','Output','Input clock','Divider','Sample rate'], state => {
      const divisor = oki6258Divisor(state.divider);
      return [state.playing ? 'Play' : 'Stop', ['Left + right','Left','Right','Off'][state.pan],
        state.clock+' Hz', '÷'+divisor, (state.clock/divisor).toLocaleString('en-US',{maximumFractionDigits:2})+' Hz'];
    });

  const label = document.createElement('label'), toggle = document.createElement('input');
  toggle.type = 'checkbox';
  label.append(toggle, ' Show last ADPCM waveform');
  const canvas = document.createElement('canvas'), caption = document.createElement('small');
  canvas.width = 384;
  canvas.height = 64;
  canvas.style.maxWidth = '100%';
  canvas.setAttribute('aria-label', 'OKIM6258 decoded ADPCM waveform');
  canvas.hidden = caption.hidden = true;
  root.append(label, canvas, caption);

  let position = 0, looping = false, scan, captures, shown, revision = 0;
  let decoder;
  const moduleFactory = () => decoder ??= import('../generated/okim6258_wasm.js').then(m => m.default());
  const header = new Ym2612VGM(buffer, {logger:null}).header;
  async function updateWave(position, looping) {
    if (!captures) return;
    const hit = lastOki6258Hit(captures.events, position, captures.time,
      looping && header.loopOffset ? header.loopSamples : 0);
    if (shown === hit) return;
    shown = hit;
    const serial = ++revision;
    canvas.hidden = true;
    if (!hit) {caption.textContent = 'No ADPCM hit yet.'; return;}
    caption.textContent = 'Decoding ADPCM…';
    try {
      const sample = captures.samples.get(hit.sampleId);
      const pcm = await renderSamplePreview(sample, hit, {getFactory: () => moduleFactory});
      if (revision !== serial) return;
      const bins = Math.min(canvas.width, pcm.left.length);
      const min = new Float32Array(bins).fill(1), max = new Float32Array(bins).fill(-1);
      for (let i = 0; i < pcm.left.length; i++) {
        const bin = Math.floor(i*bins/pcm.left.length);
        min[bin] = Math.min(min[bin], pcm.left[i], pcm.right[i]);
        max[bin] = Math.max(max[bin], pcm.left[i], pcm.right[i]);
      }
      drawWave(canvas, min, max);
      canvas.hidden = false;
      caption.textContent = 'ADPCM at '+(hit.startTime/44100).toFixed(3)+' s · '+(pcm.left.length/44100).toFixed(3)+' s shown';
    } catch (error) {
      if (revision === serial) caption.textContent = error.message;
    }
  }
  toggle.onchange = async () => {
    revision++;
    shown = null;
    caption.hidden = !toggle.checked;
    canvas.hidden = true;
    if (!toggle.checked) {scan?.abort(); return;}
    if (!captures) {
      const own = scan = new AbortController();
      caption.textContent = 'Reading ADPCM intervals…';
      try {
        const result = await extractSamples(buffer, {signal:own.signal});
        if (own.signal.aborted) return;
        captures = {time:result.time, events:result.events.filter(e => e.chip === 'okim6258' && e.channel===index+1),
          samples:new Map(result.samples.filter(s => s.chip === 'okim6258').map(s => [s.id,s]))};
      } catch (error) {
        if (!own.signal.aborted) caption.textContent = error.message;
        return;
      }
    }
    // A newly opened tab may not have received its first monitor tick yet.
    const cursor = readCursor?.() ?? {position, looping};
    await updateWave(cursor.position, cursor.looping);
  };
  return {root, render(nextPosition, nextLooping) {
    readout.render(nextPosition, nextLooping);
    position = nextPosition;
    looping = nextLooping;
    if (toggle.checked) updateWave(position, looping);
  }, dispose() {scan?.abort(); revision++;}};
}
