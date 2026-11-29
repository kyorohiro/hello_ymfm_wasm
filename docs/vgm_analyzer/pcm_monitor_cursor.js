// SPDX-License-Identifier: BSD-3-Clause
import {Ym2612VGM} from '../js/ym2612vgm.js';

export function createPcmMonitorCursor(buffer,reset,apply,advance) {
  let parser, next, loopStart, lastTarget;
  function rewind() {
    parser = new Ym2612VGM(buffer,{logger:null});
    next = 0; loopStart = -1; lastTarget = -1; reset(parser.header);
  }
  rewind();
  return {seek(target,looping=false,budget=32768) {
    if (target < lastTarget) rewind();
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
      else apply(event,next,parser);
    }
    advance?.(target);
    return true;
  }};
}
