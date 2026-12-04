// SPDX-License-Identifier: BSD-3-Clause
import {CLOCK,T6W28} from '../synth-ngp/t6w28.js';

export function extractPocketTimeline(parser) {
  const chip = new T6W28(44100);
  const voices = Array.from({length:3}, () => ({period:0,start:0,rows:[]}));
  let time = 0, dirty = true;
  function update(ch, period) {
    const voice = voices[ch];
    if (period === voice.period) return;
    if (voice.period) {
      const hz = CLOCK / (32 * voice.period);
      voice.rows.push(voice.start,time,69 + 12*Math.log2(hz/440),0);
    }
    voice.start = time;
    voice.period = period;
  }
  while (!parser.ended) {
    const event = parser.step();
    if (event.type === 'psg-write') {
      chip.write(event.chipIndex ? 0 : 1,event.value);
      dirty = true;
    } else if (event.type === 'wait' && event.samples > 0) {
      // Coalesce latch/data and stereo writes occurring at the same VGM time.
      if (dirty) {
        const [right,left] = chip.reg;
        for (let ch=0; ch<3; ch++) {
          const reg = 2*ch;
          const audible = left[reg+1] < 15 || right[reg+1] < 15;
          update(ch,audible ? left[reg] || 1 : 0);
        }
        dirty = false;
      }
      time += event.samples;
    }
  }
  const channels = voices.map((voice,ch) => {
    update(ch,0);
    return {name:'CH'+(ch+1),data:Float64Array.from(voice.rows)};
  });
  return {channels,time,modes:['Tone']};
}
