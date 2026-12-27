// SPDX-License-Identifier: BSD-3-Clause
interface ProjectNote {
  /** Release this attack only. Safe after retriggering the same instrument and key. */
  noteOff(): void;
}
interface ProjectInstrument {
  /** Hold a note name (E3, F#4) or MIDI key until noteOff or the next attack. III CH4 keeps its saved noise key. */
  noteOn(note: string | number): ProjectNote;
  /** Release this instrument if it still owns the sounding note. */
  noteOff(): void;
}
/** Table name or path, or duration/byte pairs. Wave uses 16 packed bytes. */
type SquareTable = string | number[] | Uint8Array;
type SquareEnvelope = { initial:number; direction:"down"|"up"; pace:number };
type SquareVolume = SquareTable | SquareEnvelope | (SquareEnvelope & {duration:number})[];
interface SquareRelease {
  /** Tetorica fade in milliseconds before REST. Default 8, zero skips the fade. */
  releaseMs?: number;
}
interface SquareVoice extends SquareRelease {
  duty?: 0|1|2|3;
  volume?: SquareVolume;
  vibrato?: SquareTable;
  wave?: SquareTable;
  /** Wave NR32 (0, 32, 64, 96), or I macro level (0–15). */
  level?: number;
  /** Legend III noise key 0–11. */
  key?: number;
}
type EffectRow = { ticks: number; envelope?: number; volume?: number; direction?: "up"|"down"; pace?: number };
/** Counts include the first pass. FOREVER is Adventure only. */
type EffectControl = {loop: number | "FOREVER"} | "ENDLOOP" | "END";
interface SquareEffect {
  /** Raw NR10, NR11 and 11-bit period code. */
  ch1?: (EffectControl | EffectRow & {sweep?: number; duty?: number; frequency: number; trigger?: boolean; lengthEnable?: boolean; nr14Unused?: number})[];
  ch4?: (EffectControl | EffectRow & {polynomial?: number; shift?: number; divisor?: number; width?: 7|15})[];
}
type SquareChannel = 0|1|2|3;
/** Opcode availability and units depend on the driver and channel. See Sequence Reference. */
interface SquareSequenceTrack {
  label(name: string): void;
  NOTE(pitch: string, length: number): void;
  HOLD(length: number): void;
  REST(length: number): void;
  OCTAVE(octave: number): void;
  SHIFT(shift: number): void;
  VOLUME(address: number | string): void;
  JUMP(target: number | string): void;
  REPEAT(target: number | string): void;
  COUNTER(byte: number): void;
  VIBRATO(address: number | string): void;
  DUTY(duty: number): void;
  STEREO(routing: number): void;
  REPEAT2(target: number | string): void;
  COUNTER2(byte: number): void;
  JUMPIF(byte: number, target: number | string): void;
  END(): void;
  F_VOLUME(address: number | string): void;
  F_JUMP(target: number | string): void;
  F_REPEAT(target: number | string): void;
  F_COUNTER(byte: number): void;
  F_VIBRATO(address: number | string): void;
  F_DUTY(duty: number): void;
  F_STEREO(routing: number): void;
  F_REPEAT2(target: number | string): void;
  F_COUNTER2(byte: number): void;
  F_JUMPIF(byte: number, target: number | string): void;
  TEMPO(byte: number): void;
  CONTROL_EC(byte: number): void;
  CONTROL_FC(byte: number): void;
  F_TEMPO(byte: number): void;
  VOLUME(level: number): void;
  WAVE(address: number | string): void;
  F_VOLUME(level: number): void;
  F_WAVE(address: number | string): void;
  NOTE(key: number, lengthCode: number): void;
  WAIT_0F(): void;
  REST(lengthCode: number): void;
  HOLD(lengthCode: number): void;
  LEVEL(gain: number): void;
  CONTROL_F5(byte: number): void;
  MACRO(selector: number | string): void;
  WAVE(waveIndex: number | string): void;
  COUNTER(passes: number): void;
  JZ(target: number | string): void;
  ENTRY(target: number | string): void;
  LIMIT(): void;
  SHIFT(shiftCode: number): void;
  ENVELOPE(volume: string): void;
  E_ENVELOPE(volume: string): void;
  MODULATION(vibrato: string): void;
  SETUP(...args: [
    ...([] | [tempo: number]),
    ...([pitch: string] | [pitchLo: number, pitchHi: number]),
    ...([volume: string, duty: number] | [envLo: number, envHi: number, duty: number]
      | [level: number, wave: string] | [level: number, waveLo: number, waveHi: number]),
    routing: number
  ]): void;
  ENVELOPE(envLo: number, envHi: number): void;
  MODULATION(pitchLo: number, pitchHi: number): void;
  JEQ(byte: number, target: number | string): void;
  SETUP(pitchLo: number, pitchHi: number, envLo: number, envHi: number, duty: number, routing: number): void;
  SKIP(byte: number): void;
  SETUP(tempo: number, pitchLo: number, pitchHi: number, envLo: number, envHi: number, duty: number, routing: number): void;
  WAVE_LEVEL(level: number): void;
  WAVE(waveLo: number, waveHi: number): void;
  SETUP(pitchLo: number, pitchHi: number, level: number, waveLo: number, waveHi: number, routing: number): void;
  NOISE(noiseIndex: number, lengthCode: number): void;
  E_ENVELOPE(envLo: number, envHi: number): void;
  E_JUMP(target: number | string): void;
  E_REPEAT(target: number | string): void;
  E_COUNTER(byte: number): void;
  E_STEREO(routing: number): void;
  E_REPEAT2(target: number | string): void;
  E_COUNTER2(byte: number): void;
  E_JEQ(byte: number, target: number | string): void;
}
interface SquareSequence {
  track(channel: SquareChannel, base: number, bounded?: boolean): SquareSequenceTrack;
  play(): void;
}
interface ProjectDriver {
  /** Build a score using this Project's tables and driver clock. */
  createSequence(profile?: "ffa" | "ffl1" | "ffl2" | "ffl3", track?: number): SquareSequence;
  /** Assign a saved instrument or settings for the next attack. CH4 is III only. */
  setInstrument(ch: SquareChannel, source: string | SquareVoice | {format:string;profile:string;attack:object;tables?:{kind:string;base:number;bytes:number[]}[]}, options?:SquareRelease): void;
  setDuty(ch:0|1, duty:0|1|2|3): void;
  setVolume(ch:0|1|3, table:SquareVolume): void;
  setVolume(ch:2, level:number): void;
  setVibrato(ch:0|1|2, table:SquareTable): void;
  setWave(ch:2, table:SquareTable): void;
  /** Loop an inline volume array only when loop is true. Fixed envelopes and Project tables keep their own behavior. */
  noteOn(ch:SquareChannel, note:string|number, options?:{loop?:boolean}):void;
  /** Override the instrument release time for this note only. */
  noteOff(ch:SquareChannel, options?:SquareRelease):void;
  /** Play CH1 and/or CH4 records. Resolves on end or replacement. */
  playSfx(source:string|SquareEffect):Promise<void>;
  /** Built-in CH1 for the active driver. No sequence or saved instrument required. */
  instrument(): ProjectInstrument;
  /** Adventure / Legend II only. Names refer to Project tables without extensions. */
  instrument(options: { channel?: 0|1; duty?: 0|1|2|3; volume?: string; vibrato?: string } | { channel: 2; level?: 0|32|64|96; vibrato?: string; wave?: string }): ProjectInstrument;
  /** Select a saved Project attack, for example /instruments/Lead.json. */
  instrument(path: string): ProjectInstrument;
}
declare function useSoundChip(name: "square-gb"): Promise<ProjectDriver>;
declare function useSoundChip(name: "gameboy"): Promise<DirectGameboy>;
declare const CH1: 0, CH2: 1, CH3: 2, CH4: 3;
/** Returns note names that both Square instruments and DMG voices accept. */
declare function scale(root: string, name: "majorPentatonic"|"minorPentatonic"|"major"|"minor", octaves?: number): string[];
declare function choose<T>(values: T[]): T;
declare function setBpm(bpm: number): void;
declare function beat(beats?: number): Promise<void>;
declare function sleep(seconds: number): Promise<void>;
declare function liveLoop(name: string, body: () => Promise<void>): void;
declare function log(...values: unknown[]): void;
declare function file(path: string, options?: {type?: "text"}): Promise<string>;
declare function file(path: string, options: {type: "json"}): Promise<unknown>;

type DmgDuty = 0.125 | 0.25 | 0.5 | 0.75;
type DmgEnvelope = {direction?: 'up'|'down'; period?: number};
type DmgNoise = {width?: 7|15; shift?: number; divisor?: number};
interface DmgGate<Args extends number[]> {
  keyOn(...args: Args): Promise<void>;
  keyOff(...args: Args): Promise<boolean>;
  noteOff(...args: Args): Promise<boolean>;
}
interface DmgPitch<Args extends number[]> {
  setNote(...args: [...Args, string|number]): Promise<number>;
  setFrequency(...args: [...Args, number]): Promise<number>;
  noteOn(...args: [...Args, string|number]): Promise<void>;
}
/** Direct DMG registers. Initialized automatically on first use. */
interface DirectGameboy extends DmgGate<[0|1|2|3]>, DmgPitch<[0|1|2]> {
  readonly clock: 4194304;
  readonly channels: 4;
  pulse: DmgGate<[0|1]> & DmgPitch<[0|1]> & {
    setVoice(ch:0|1, voice:{duty?:DmgDuty; volume?:number; envelope?:DmgEnvelope}):Promise<void>;
    setDuty(ch:0|1, duty:DmgDuty):Promise<void>;
    setEnvelope(ch:0|1, settings:DmgEnvelope & {volume?:number}):Promise<void>;
    setSweep(settings:DmgEnvelope & {shift?:number}):Promise<void>;
  };
  wave: DmgGate<[]> & DmgPitch<[]> & {
    stopAndSetWaveform(samples:number[]|Uint8Array):Promise<void>;
    setWaveform(samples:number[]|Uint8Array):Promise<void>;
    setLevel(level:0|0.25|0.5|1):Promise<void>;
  };
  noise: DmgGate<[]> & {
    setVoice(voice:DmgNoise & {volume?:number; envelope?:DmgEnvelope}):Promise<void>;
    setEnvelope(settings:DmgEnvelope & {volume?:number}):Promise<void>;
    setParameters(settings:DmgNoise):Promise<void>;
  };
  setMasterVolume(left:number,right:number):Promise<void>;
  setPan(ch:0|1|2|3,left:boolean,right:boolean):Promise<void>;
  writeRegister(offset:number,value:number):Promise<void>;
  /** Source follows the selected Sound Chip channel. Register values belong to the Code APU. */
  getState():Promise<{editorSource:"pulse"|"wave"|"noise";clock:number;initialized:boolean;registers:number[];voice:number[]}>;
  setClock(clock:4194304):Promise<number>;
  allNotesOff():Promise<void>;
  initialize():Promise<void>;
  reset():Promise<void>;
  dispose():Promise<void>;
}
