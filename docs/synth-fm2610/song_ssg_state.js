// SPDX-License-Identifier: BSD-3-Clause
import {readSsgRegisters} from '../synth/synth_ssg_registers.js';

export function isFm2610SongSsgRegister(port, register) {
  return port === 0 && Number.isInteger(register) && register >= 0 && register <= 0x0d;
}

export function createFm2610SongSsgState() {
  const registers = new Uint8Array(14);
  let observed = false;
  let cached = null;

  return {
    reset() {
      registers.fill(0);
      observed = false;
      cached = null;
    },
    write(register, value) {
      if (!observed || registers[register] !== value) cached = null;
      observed = true;
      registers[register] = value;
    },
    saveState() { return {registers: registers.slice(), observed}; },
    loadState(state) {
      registers.set(state.registers);
      observed = state.observed;
      cached = null;
    },
    snapshot() {
      if (!observed) return null;
      if (cached) return cached;
      cached = readSsgRegisters(registers);
      return cached;
    },
  };
}
