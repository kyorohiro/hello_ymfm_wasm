// SPDX-License-Identifier: BSD-3-Clause
interface ProjectNote {
  /** Release this attack only. Safe after retriggering the same instrument and key. */
  noteOff(): void;
}
interface ProjectInstrument {
  /** Hold a MIDI key until noteOff or the next attack. III CH4 keeps its saved noise key. */
  noteOn(midi: number): ProjectNote;
  /** Release this instrument if it still owns the sounding note. */
  noteOff(): void;
}
interface ProjectDriver {
  /** Play /sfx/hit.sfx in the shared audition slot. Resolves on end or replacement. */
  playSfx(path: string): Promise<void>;
  /** Select a saved Project attack, for example /instruments/Lead.json. */
  instrument(path: string): ProjectInstrument;
}
declare function useSoundChip(name: "square-gb"): Promise<ProjectDriver>;
declare function setBpm(bpm: number): void;
declare function beat(beats?: number): Promise<void>;
declare function sleep(seconds: number): Promise<void>;
declare function liveLoop(name: string, body: () => Promise<void>): void;
declare function log(...values: unknown[]): void;
declare function file(path: string, options?: {type?: "text"}): Promise<string>;
declare function file(path: string, options: {type: "json"}): Promise<unknown>;
