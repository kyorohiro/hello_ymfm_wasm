// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {createSegaPcmSamples} from './segapcm_samples.js';
import {mountPcmVoicePanel} from './k053260_monitor.js';
import {drawWave} from '../synth-cps1/sample-view.js';

export function createSegaPcmCursor(buffer) {
  let state, clock, resetCount = 0;
  const cursor = createPcmMonitorCursor(buffer, header => {
    clock = header.segaPcmClock & 0x3fffffff;
    state = createSegaPcmSamples(clock, header.segaPcmBankShift, header.segaPcmBankMask, {captureHistory:false});
    resetCount++;
  }, (event,time) => state.apply(event,time), time => state.advance(time));
  return {seek:cursor.seek, get state(){return state;}, get clock(){return clock;},
    get revision(){return resetCount + '/' + state.generation;}};
}

export function mountSegaPcmMonitor(root, buffer) {
  const cursor = createSegaPcmCursor(buffer);
  const hex = n => '0x' + n.toString(16).toUpperCase().padStart(4,'0');
  return mountPcmVoicePanel(root,'Sega PCM',16,cursor,
    ['ROM bank base','Start at enable','End (exclusive)','Loop address','Position','Playback rate','Volume L / R'],
    i => !(cursor.state.voices[i].ctrl & 1), (i,canvas,view) => {
      const state = cursor.state, voice = state.voices[i];
      const bank = state.bankBase(voice), end = (voice.end+1)*256;
      const loop = !(voice.ctrl & 2), start = voice.start;
      const values = [hex(bank),start === null ? '—' : hex(start),hex(end),loop ? hex(voice.loop) : 'Off',
        hex(voice.addr >>> 8),(cursor.clock/128*voice.freq/256).toFixed(1)+' Hz',(voice.left&127)+' / '+(voice.right&127)];
      // Show the first pass beginning at key-on. A range can wrap within its 64 KiB bank.
      const length = start === null || (start>>>8) === ((voice.end+1)&255) ? 0 : (end-start+65536)%65536;
      const key = [cursor.revision,bank,start,length].join('/');
      if (view.waveKey !== key) {
        view.waveKey = key;
        const columns = Math.min(length,canvas.width);
        const min = new Float32Array(columns).fill(1), max = new Float32Array(columns).fill(-1);
        view.hasWave = length > 0;
        for (let n=0;n<length;n++) {
          const address = bank + ((start+n)&65535);
          if (!state.present[address]) {view.hasWave=false;break;}
          const col = Math.floor(n*columns/length), sample = (state.rom[address]-128)/128;
          min[col] = Math.min(min[col],sample); max[col] = Math.max(max[col],sample);
        }
        if (view.hasWave) drawWave(canvas,min,max);
        else canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
      }
      canvas.hidden = !view.hasWave;
      return values;
    }, ['ROM bank base','Position','Volume L / R']);
}
