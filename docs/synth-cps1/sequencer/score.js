// SPDX-License-Identifier: BSD-3-Clause
import {Cps1Track} from './track.js';

const slotOrder = [
  'FM1', 'FM2', 'FM3', 'FM4', 'FM5', 'FM6', 'FM7', 'FM8',
  'OKI1', 'OKI2', 'OKI3', 'OKI4'
];

// Logical score time. The original driver's IRQ cadence and slot order need a ROM trace.
export class Cps1Score {
  #tracks;
  #tick;
  #fault;
  #limit;

  constructor(tracks, {version, maxInstructionsPerTick = 4096} = {}) {
    if (!Array.isArray(tracks) || !tracks.length) throw TypeError('Expected one or more tracks');
    if (!Number.isSafeInteger(maxInstructionsPerTick) || maxInstructionsPerTick < 1)
      throw RangeError('Expected a positive per-tick instruction limit');
    const bySlot = new Map();
    for (const {slot, bytes, base = 0} of tracks) {
      if (!slotOrder.includes(slot) || bySlot.has(slot)) throw Error('Invalid or duplicate slot: ' + slot);
      bySlot.set(slot, new Cps1Track(bytes, {version, base}));
    }
    this.#tracks = slotOrder.filter(slot => bySlot.has(slot)).map(slot => [slot, bySlot.get(slot)]);
    this.#limit = maxInstructionsPerTick;
    this.reset();
  }

  reset() {
    this.#tick = null;
    this.#fault = null;
    for (const [, track] of this.#tracks) track.reset();
  }

  get ended() {
    return this.#tracks.every(([, track]) => track.ended);
  }

  getState() {
    return {
      tick: this.#tick, ended: this.ended, fault: structuredClone(this.#fault),
      tracks: Object.fromEntries(this.#tracks.map(([slot, track]) => [slot, track.getState()]))
    };
  }

  stepTick() {
    if (this.ended || this.#fault) return null;
    if (this.#tick === null) this.#tick = 0;
    else {
      this.#tick++;
      for (const [, track] of this.#tracks) track.advanceTick();
    }
    const instructions = [];
    for (const [slot, track] of this.#tracks) {
      try {
        while (track.ready) {
          if (instructions.length >= this.#limit) throw Error('Per-tick instruction limit reached');
          instructions.push({slot, ...track.stepInstruction()});
        }
      } catch (error) {
        this.#fault = {slot, pc: track.getState().pc, message: error.message};
        break;
      }
    }
    return {tick: this.#tick, instructions, fault: structuredClone(this.#fault)};
  }
}
