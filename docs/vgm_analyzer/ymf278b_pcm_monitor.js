// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {mountPcmVoicePanel} from './k053260_monitor.js';
import {readOpl4PcmPitch} from './ymf278b_samples.js';

export function createOpl4PcmCursor(buffer) {
  const registers = new Uint8Array(256);
  const waves = new Int16Array(24);
  let clock;
  const cursor = createPcmMonitorCursor(buffer, header => {
    clock = header.ymf278bClock & 0x3fffffff;
    registers.fill(0);
    waves.fill(-1);
  }, event => {
    if (event.type !== 'ymf278b-write' || event.port !== 2 || event.chipIndex) return;
    const {register,value} = event;
    registers[register] = value;
    // Writing the low byte loads the wave header using the current high bit.
    if (register >= 8 && register < 32) {
      const ch = register - 8;
      waves[ch] = value | ((registers[ch+0x20] & 1) << 8);
    }
  });
  return {seek:cursor.seek, keyed:ch => Boolean(registers[0x68+ch] & 128), voice(ch) {
    const pan = registers[0x68+ch] & 15;
    return {wave:waves[ch], ...readOpl4PcmPitch(registers,ch,clock),
      level:registers[0x50+ch] >> 1, pan:pan < 8 ? pan : pan-16};
  }};
}

export function mountOpl4PcmMonitor(root, buffer, mutes) {
  const cursor = createOpl4PcmCursor(buffer);
  return mountPcmVoicePanel(root, 'YMF278B PCM', 24, cursor,
    ['PCM channel','Wave number','Key gate','Octave / F-number','Sample rate','Total level (attenuation)','Pan','CH on/off'],
    cursor.keyed, (ch,canvas) => {
      canvas.hidden = true;
      const {wave,oct,fnum,rate,level,pan} = cursor.voice(ch);
      const balance = pan === -8 ? 'Silent' : pan === 0 ? 'Center' : (pan < 0 ? 'Left ' : 'Right ')+Math.abs(pan);
      return ['CH'+(ch+1),wave < 0 ? '—' : wave,cursor.keyed(ch) ? 'On' : 'Off',oct+' / '+fnum,
        rate.toLocaleString('en-US',{maximumFractionDigits:1})+' Hz',level+' / 127',balance,mutes[ch] ? 'Off' : 'On'];
    });
}
