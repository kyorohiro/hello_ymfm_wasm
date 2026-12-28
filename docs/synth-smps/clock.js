// SPDX-License-Identifier: BSD-3-Clause
import {cursor, step} from './driver.js';

import {initDAC,triggerDAC,estimateDACPause} from './dac.js';
import {initFM, commandFM, updateFM} from './fm.js';

import {initPSG,commandPSG,updatePSG} from './psg.js';

export function startClock(song, write = null, writePSG = null, {previousDAC = false} = {}) {
  const dac=initDAC(song,write);
  if(dac) {
    const ym=write,psg=writePSG;
    write=(...args)=>{ dac.fmWrites++; ym(...args); };
    if(psg) writePSG=value=>{ dac.psgWrites++; psg(value); };
  }
  return {
    song, write, dac, previousDAC, frame:0, ticks:0, tempo:song.tempo, accumulator:song.tempo,
    tracks:song.tracks.map(t=>({
      ...cursor(t), fm:write && initFM(t), psg:writePSG && initPSG(t,song.psg,writePSG), divider:song.divider, wait:1, saved:0, last:null, event:null
    })),
    ended:false
  };
}

// One retail music update, excluding PAL compensation and SFX.
// No carry means TempoWait's increment cancels the track decrement.
export function advance(clock) {
  if (clock.ended) return;
  if(clock.dac) clock.dac.fmWrites=clock.dac.psgWrites=clock.dac.pauseCycles=0;
  clock.frame++;
  const sum = clock.accumulator + clock.tempo;
  clock.accumulator = sum & 255;
  const carry = sum >= 256;
  if (carry) clock.ticks++;
  for (const track of clock.tracks) {
    if (track.stopped) continue;
    if (carry) track.wait = (track.wait - 1) & 255;
    if (!carry || track.wait) {
      if (track.fm) updateFM(track,clock.write,false);
      if (track.psg) updatePSG(track,false);
      continue;
    }
    if (track.fm) track.fm.hold=false;
    if (track.psg) track.psg.hold=false;
    for (let budget=1024; ; budget--) {
      if (!budget) throw Error(track.label+' exceeded the per-tick instruction limit');
      const row = step(clock.song,track);
      const {op,raw} = row;
      track.last = row;
      track.lastFrame = clock.frame;
      if (clock.dac && track.label==='DAC' && op===0xe0) clock.write(0xb6,raw[1],1);
      if (track.fm) commandFM(clock.song,track,row,clock.write);
      if (track.psg) commandPSG(track.psg,row);
      if (op === 0xe4) {
        clock.ended = true;
        clock.restore = true;
        // Restore only the shared output mode. Resuming the prior song
        // requires its saved tracks, which the standalone player lacks.
        if(clock.dac) {
          // The Z80 can still feed $2A after $2B disconnects the DAC.
          clock.write(0x2b,clock.previousDAC ? 128 : 0,0);
        }
        return;
      }
      if (track.stopped) break;
      if (op < 0xe0) {
        if (op >= 128) track.event = op;
        const duration = op < 128 ? op : raw[1];
        if (duration !== undefined) track.saved = duration * track.divider & 255;
        track.wait = track.saved;
        if (clock.dac && track.label==='DAC') triggerDAC(clock.dac,track.event);
        if (track.fm) updateFM(track,clock.write,true);
        if (track.psg) updatePSG(track,true);
        break;
      }
      if (op === 0xe5) track.divider = raw[1];
      if (op === 0xea) clock.tempo = raw[1];
      if (op === 0xeb) for (const t of clock.tracks) t.divider = raw[1];
    }
  }
  if(clock.dac?.active) clock.dac.pauseCycles=estimateDACPause(clock,carry);
  clock.ended = clock.tracks.every(t=>t.stopped);
}
