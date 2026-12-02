// SPDX-License-Identifier: BSD-3-Clause
import {HuC6280} from './huc6280.js';
import {HESBus, IRQ_VDC} from './bus.js';
import {parseHES} from './hes-file.js';

const clock = 7159090;
const vblankPeriod = Math.round(clock / 59.826);
const sentinel = 0x1ff0;

// Capture a bounded performance. HES does not declare a song length or loop point.
export function captureHes(input, {track, seconds: playSeconds = 120, fadeSeconds = 0} = {}) {
  if (!Number.isFinite(playSeconds) || playSeconds <= 0 || !Number.isFinite(fadeSeconds) || fadeSeconds < 0) throw Error('Invalid HES play or fade time');
  const seconds = playSeconds + fadeSeconds;
  const bytes = new Uint8Array(input);
  if (bytes.length > 4 * 1024 * 1024) throw Error('HES image exceeds 4 MiB');
  const song = parseHES(bytes);
  if (song.version !== 0 || song.blocks.some(b => b.physicalAddress + b.data.length > 0x200000)) throw Error('Unsupported HES memory image');
  track ??= song.startSong;
  if (!Number.isInteger(track) || track < 0 || track > 255 || !(Number.isFinite(seconds) && seconds > 0 && seconds * 44100 <= 0xffffffff)) throw Error('Invalid HES capture range');
  let output = new Uint8Array(65536), pos = 0x100, cycles = 0, lastSample = 0, writes = 0;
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
      byte(0x61); byte(count & 255); byte(count >> 8);
      lastSample += count;
    }
  }
  const bus = new HESBus(song, (reg, value) => {
    if (reg > 9) return;
    waitUntil(Math.floor(cycles * 44100 / clock));
    byte(0xb9); byte(reg); byte(value);
    writes++;
  });
  const cpu = new HuC6280(bus);
  cpu.reset();
  cpu.a = track;
  cpu.s = 255;
  cpu.push2(sentinel - 1);
  cpu.pc = song.requestAddress;
  let nextBlank = vblankPeriod;
  while (cycles < seconds * clock) {
    cpu.irqLine = bus.irqAsserted;
    cpu.irqVector = bus.irqVector;
    const idle = cpu.pc === sentinel;
    if (idle && cpu.irqLine) cpu.fi = 0;
    let elapsed;
    if (idle && !cpu.irqLine) {
      elapsed = Math.min(nextBlank - cycles, bus.timerEventIn());
    } else {
      elapsed = cpu.step() * (cpu.fast ? 1 : 4);
      if (cpu.irqTaken && cpu.irqVector === 0xfff8) bus.acknowledge(IRQ_VDC);
    }
    bus.advanceTimer(elapsed);
    cycles += elapsed;
    while (cycles >= nextBlank) {
      nextBlank += vblankPeriod;
      bus.raise(IRQ_VDC);
    }
  }
  waitUntil(Math.floor(seconds * 44100));
  byte(0x66);
  output.set([0x56,0x67,0x6d,0x20]);
  const header = new DataView(output.buffer);
  for (const [offset,value] of [[4,pos-4],[8,0x161],[0x34,0xcc],[0x18,lastSample],[0xa4,clock/2]]) header.setUint32(offset,value,true);
  return {buffer:output.buffer.slice(0,pos), sourceHeader:{format:'HES',track, captureSeconds:seconds, playSeconds, fadeSeconds, psgWrites:writes, audio:'HuC6280 PSG'}};
}
