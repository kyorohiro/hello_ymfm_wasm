// SPDX-License-Identifier: BSD-3-Clause
import {cursor, step} from './driver.js';

export function startClock(song) {
  return {
    song, frame:0, ticks:0, tempo:song.tempo, accumulator:song.tempo,
    tracks:song.tracks.map(t=>({
      ...cursor(t), divider:song.divider, wait:1, saved:0, last:null, event:null
    })),
    ended:false
  };
}

// One retail music update, excluding PAL compensation and SFX.
// No carry means TempoWait's increment cancels the track decrement.
export function advance(clock) {
  if (clock.ended) return;
  clock.frame++;
  const sum = clock.accumulator + clock.tempo;
  clock.accumulator = sum & 255;
  if (sum < 256) return;
  clock.ticks++;
  for (const track of clock.tracks) {
    if (track.stopped) continue;
    track.wait = (track.wait - 1) & 255;
    if (track.wait) continue;
    for (let budget=1024; ; budget--) {
      if (!budget) throw Error(track.label+' exceeded the per-tick instruction limit');
      const row = step(clock.song,track);
      const {op,raw} = row;
      track.last = row;
      track.lastFrame = clock.frame;
      if (op === 0xe4) {
        clock.ended = true;
        clock.restore = true;
        return;
      }
      if (track.stopped) break;
      if (op < 0xe0) {
        if (op >= 128) track.event = op;
        const duration = op < 128 ? op : raw[1];
        if (duration !== undefined) track.saved = duration * track.divider & 255;
        track.wait = track.saved;
        break;
      }
      if (op === 0xe5) track.divider = raw[1];
      if (op === 0xea) clock.tempo = raw[1];
      if (op === 0xeb) for (const t of clock.tracks) t.divider = raw[1];
    }
  }
  clock.ended = clock.tracks.every(t=>t.stopped);
}
