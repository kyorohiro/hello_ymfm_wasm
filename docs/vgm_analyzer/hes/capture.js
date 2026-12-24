// SPDX-License-Identifier: BSD-3-Clause
import {createHesMachine} from './machine.js';

// Capture a bounded performance. HES does not declare a song length or loop point.
export function captureHes(input, {track, seconds: playSeconds, fadeSeconds = 0, maxCommands = Infinity} = {}) {
  if (!Number.isFinite(playSeconds) || playSeconds <= 0 || !Number.isFinite(fadeSeconds) || fadeSeconds < 0) throw Error('Invalid HES play or fade time');
  const seconds = playSeconds + fadeSeconds;
  if (seconds * 44100 > 0xffffffff) throw Error('Invalid HES capture range');
  let output = new Uint8Array(65536), pos = 0x100, lastSample = 0, writes = 0;
  let commands = 1; // Reserve End before recording waits and writes.
  function command(opcode, a, b) {
    if (++commands > maxCommands) throw Error('HES exceeds the '+maxCommands+' command limit. Choose fewer seconds.');
    byte(opcode); byte(a); byte(b);
  }
  function byte(value) {
    if (pos === output.length) {
      if (pos >= 16 * 1024 * 1024) throw Error('HES PSG trace exceeds 16 MiB');
      const grown = new Uint8Array(pos * 2);
      grown.set(output);
      output = grown;
    }
    output[pos++] = value;
  }
  function waitUntil(sample) {
    while (lastSample < sample) {
      const count = Math.min(65535, sample - lastSample);
      command(0x61, count & 255, count >> 8);
      lastSample += count;
    }
  }
  const machine = createHesMachine(input, track, (frame, reg, value) => {
    waitUntil(frame);
    command(0xb9, reg, value);
    writes++;
  });
  machine.runTo(Math.floor(seconds * 44100));
  waitUntil(Math.floor(seconds * 44100));
  byte(0x66);
  output.set([0x56,0x67,0x6d,0x20]);
  const header = new DataView(output.buffer);
  for (const [offset,value] of [[4,pos-4],[8,0x161],[0x34,0xcc],[0x18,lastSample],[0xa4,3579545]]) header.setUint32(offset,value,true);
  return {buffer:output.buffer.slice(0,pos), sourceHeader:{format:'HES',track:machine.track, captureSeconds:seconds, playSeconds, fadeSeconds, psgWrites:writes, audio:'HuC6280 PSG'}};
}
