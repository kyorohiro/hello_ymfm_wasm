// SPDX-License-Identifier: BSD-3-Clause
import {Cps1Track} from './track.js';

import {readSongHeader, slotOrder} from './song-header.js';

// Logical score time. The original driver's IRQ cadence and slot order need a ROM trace.
export class Cps1Score {
  #tracks;
  #tick;
  #fault;
  #limit;

  static fromBinary(bytes, {version, base = 0, headerAddress = base, maxInstructionsPerTick} = {}) {
    const {tracks} = readSongHeader(bytes, {version, base, headerAddress});
    return new Cps1Score(tracks.map(({slot, entry}) => ({slot, entry, base, bytes})),
      {version, maxInstructionsPerTick});
  }

  constructor(tracks, {version, maxInstructionsPerTick = 4096} = {}) {
    if (!Array.isArray(tracks) || !tracks.length) throw TypeError('Expected one or more tracks');
    if (!Number.isSafeInteger(maxInstructionsPerTick) || maxInstructionsPerTick < 1)
      throw RangeError('Expected a positive per-tick instruction limit');
    const bySlot = new Map();
    for (const {slot, bytes, base = 0, entry = base} of tracks) {
      if (!slotOrder.includes(slot) || bySlot.has(slot)) throw Error('Invalid or duplicate slot: ' + slot);
      bySlot.set(slot, new Cps1Track(bytes, {version, base, entry}));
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
