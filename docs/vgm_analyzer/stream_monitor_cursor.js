// SPDX-License-Identifier: BSD-3-Clause
import {Ym2612VGM} from '../js/ym2612vgm.js';

// Consume partial VGM waits so DAC stream writes are delivered up to the cursor.
export function createStreamMonitorCursor(buffer,{reset,targets,advance,snapshot,onEvent,configureParser}) {
  const parser = new Ym2612VGM(buffer,{logger:null});
  configureParser?.(parser,buffer);
  let time, remaining, loopStart, lastTarget;
  function rewind() {
    parser.reset();
    time = remaining = 0;
    loopStart = lastTarget = -1;
    reset(parser.header, parser);
  }
  rewind();
  return {read(target,looping=false) {
    if (target < lastTarget) rewind();
    lastTarget = target;
    const frameLimit = time + 44100;
    for (let budget=8192; budget>0; budget--) {
      if (remaining) {
        if (time === frameLimit && target > time) return null;
        const count = Math.min(remaining,target-time,frameLimit-time,1024);
        if (!count) return snapshot(time);
        parser.consumeWait(targets,count,n => {time+=n;advance?.(n,time);});
        remaining -= count;
        continue;
      }
      if (parser.ended) {
        if (!looping || loopStart < 0 || time <= loopStart) return snapshot(time);
        parser.position = parser.header.loopOffset;
        parser.ended = false;
      }
      if (parser.hasLoop() && parser.position === parser.header.loopOffset) loopStart=time;
      const event = onEvent ? parser.step() : parser.playStep(targets);
      onEvent?.(event);
      if (event.type === 'wait') remaining=event.samples;
    }
    return null;
  }};
}
