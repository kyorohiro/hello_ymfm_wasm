// SPDX-License-Identifier: BSD-3-Clause
// Tetorica SMPS Code · /index.js runs inside an async function.
// Project paths refer to applied sounds. Importing a ZIP never runs code.
declare const CH1: 0, CH2: 1, CH3: 2, CH4: 3, CH5: 4, CH6: 5;
declare const PSG1: 0, PSG2: 1, PSG3: 2;

interface SmpsMod {
  /** Initial delay in 60 Hz updates, 0–255. */
  delay: number;
  /** Updates per step, 1–255. Zero wraps to 256. */
  speed: number;
  /** Signed change in FM frequency word or PSG period, −128–127. */
  delta: number;
  /** Steps per sweep, 0–255. The first sweep starts at half count. */
  steps: number;
}

interface SmpsSettings {
  /** Higher means quieter. FM 0–127 (default 0), PSG 0–15 (default 7). */
  attenuation?: number;
  /** SMPS MOD parameters. Omit to disable modulation on the next note. */
  mod?: SmpsMod | null;
}

interface SmpsPart<Channel extends number> {
  /** Select an applied FM voice or PSG envelope by file path or numeric ID.
   * Replaces the settings for subsequent notes. PSG ID 0 holds a fixed level.
   * @example smps.fm.setInstrument(CH1, "fm/00.hex", { attenuation: 4 })
   */
  setInstrument(channel: Channel, file: string | number, settings?: SmpsSettings): void;
  /** Trigger a written Sequence pitch (60 = C4). PSG uses the project's period table. */
  noteOn(channel: Channel, note: string | number): void;
  /** Release FM or silence PSG on this channel. */
  noteOff(channel: Channel): void;
}

interface SmpsClient {
  /** YM2612 CH1–CH5. CH6 is available only without a DAC bank. */
  fm: SmpsPart<0 | 1 | 2 | 3 | 4 | 5>;
  /** PSG1–PSG3. Requires a project PSG bank. */
  psg: SmpsPart<0 | 1 | 2>;
  dac: {
    /** Play one mapped drum, replacing the last hit. Use "dac/81.hex" or 0x81. */
    play(file: string | number): void;
  };
}

/** Access this project's applied SMPS instruments. */
declare function useSoundChip(name: "smps"): Promise<SmpsClient>;
/** Set the Code beat clock. MOD and envelopes still update at 60 Hz. */
declare function setBpm(bpm: number): void;
/** Wait for a number of beats, including fractional beats. */
declare function beat(beats?: number): Promise<void>;
declare function nextBeat(): Promise<void>;
declare function sleep(seconds: number): Promise<void>;
/** Repeat an async body. Include an awaited beat or sleep in each iteration. */
declare function liveLoop(name: string, body: () => Promise<void>): void;
declare function stopLoop(name: string): void;
declare function stopAllLoops(): void;
declare function scale(root: string, name: "majorPentatonic"|"minorPentatonic"|"major"|"minor", octaves?: number): string[];
declare function choose<T>(values: T[]): T;
declare function log(...args: unknown[]): void;
