// SPDX-License-Identifier: BSD-3-Clause
import {HuC6280} from './huc6280.js';
import {HESBus, IRQ_VDC} from './bus.js';
import {parseHES} from './hes-file.js';

const clock = 7159090;
const vblankPeriod = Math.round(clock / 59.826);
const sentinel = 0x1ff0;

export function createHesMachine(input, track, onWrite) {
  const bytes = new Uint8Array(input);
  if (bytes.length > 4 * 1024 * 1024) throw Error('HES image exceeds 4 MiB');
  const song = parseHES(bytes);
  if (song.version !== 0 || song.blocks.some(b => b.physicalAddress + b.data.length > 0x200000)) throw Error('Unsupported HES memory image');
  track ??= song.startSong;
  if (!Number.isInteger(track) || track < 0 || track > 255) throw Error('Invalid HES subtune');
  let cycles = 0;
  const bus = new HESBus(song, (reg, value) => {
    if (reg > 9) return;
    onWrite(Math.floor(cycles * 44100 / clock), reg, value);
  });
  const cpu = new HuC6280(bus);
  cpu.reset();
  cpu.a = track;
  cpu.s = 255;
  cpu.push2(sentinel - 1);
  cpu.pc = song.requestAddress;
  let nextBlank = vblankPeriod;
  function runTo(frame) {
    const target = frame * clock / 44100;
    while (cycles < target) {
      cpu.irqLine = bus.irqAsserted;
      cpu.irqVector = bus.irqVector;
      const idle = cpu.pc === sentinel;
      if (idle && cpu.irqLine) cpu.fi = 0;
      let elapsed;
      if (idle && !cpu.irqLine) {
        elapsed = Math.min(nextBlank - cycles, bus.timerEventIn());
      } else {
        elapsed = cpu.step() * (cpu.fast ? 1 : 4);
        if (cpu.irqTaken && cpu.irqVector === 0xfff8 && bus.vblankEnabled === null) bus.acknowledge(IRQ_VDC);
      }
      bus.advanceTimer(elapsed);
      cycles += elapsed;
      while (cycles >= nextBlank) {
        nextBlank += vblankPeriod;
        if (bus.vblankEnabled !== false) bus.raise(IRQ_VDC);
      }
    }
  }
  return {track, runTo};
}
