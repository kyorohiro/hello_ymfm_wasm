// SPDX-License-Identifier: BSD-3-Clause
declare const CH1: 0, CH2: 1, CH3: 2;
interface SquareInstrument {
  /** MIDI key 36–120. Replaces the previous note on this channel. */
  noteOn(key: number): void;
  noteOff(): void;
}
interface SquareTables {
  /** Saved table name. Defaults to the Tables selector. */
  set?: string;
}
interface SquareGB {
  instrument(channel: 0 | 1, options?: SquareTables & { duty?: 0 | 1 | 2 | 3 }): SquareInstrument;
  instrument(channel: 2, options?: SquareTables & { wave?: number, level?: 0 | 32 | 64 | 96 }): SquareInstrument;
  /** Play a finite saved Sequence by name. Await completion before playing another note. */
  playSequence(name: string, options?: SquareTables): Promise<void>;
}
declare function useSoundChip(name: "square-gb"): Promise<SquareGB>;
declare function setBpm(bpm: number): void;
declare function beat(beats: number): Promise<void>;
declare function sleep(seconds: number): Promise<void>;
declare function liveLoop(name: string, body: () => Promise<void>): void;
declare function log(...values: unknown[]): void;
declare function file(path: string, options?: {type?: "text"}): Promise<string>;
declare function file(path: string, options: {type: "json"}): Promise<unknown>;
declare function file(path: string, options: {type: "arrayBuffer"}): Promise<ArrayBuffer>;
