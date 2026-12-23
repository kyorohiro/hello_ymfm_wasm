// SPDX-License-Identifier: BSD-3-Clause
export const cps1Declarations = () => `
interface Console {
  log(...args:unknown[]):void;
  warn(...args:unknown[]):void;
  error(...args:unknown[]):void;
  table(data:unknown,columns?:string[]):void;
}
declare var console:Console;
type Cps1Version = '2.00'|'3.50'|'4.25'|'5.00'|'5.02';
type Cps1Slot = 'FM1'|'FM2'|'FM3'|'FM4'|'FM5'|'FM6'|'FM7'|'FM8'|'OKI1'|'OKI2'|'OKI3'|'OKI4';
type Cps1Source = string | Partial<Record<Cps1Slot,[string,...(string|number)[]][]>>;
interface Cps1Options {
  version?:Cps1Version; base?:number; headerAddress?:number; maxInstructionsPerTick?:number;
  fmInstrumentTable?:Uint8Array; okiInstrumentTable?:Uint8Array;
  okiMode?:'manual'|'driver'; sampleBank?:Uint8Array; voice?:1|2|3|4; attenuation?:number;
}
interface Cps1TrackState {
  pc:number; tick:number; wait:number; gate:number; gateFactor:number; noteFlags:number; fmOctave?:number;
  noteCode:number|null; ended:boolean; loops:({pc:number;counter?:number;remaining:number}|null)[];
  tempoRaw:number|null; instrument:number|null; volume:number|null; pan:number|null;
  globalTransposeRaw:number|null; transposeRaw:number|null; bendRaw:number|null;
  portamentoRate:number|null; masterVolume:number|null; tlBias:number|null;
}
interface Cps1Write {register:number;value:number}
type Cps1Frame = {tick:number;tickComplete:boolean;instructions:{pc:number;slot:Cps1Slot;mnemonic:string;okiAttenuation?:number|null;okiTrigger?:number;bytes:number[];operands:unknown[]}[];
    gateReleases:{tick?:number;slot:Cps1Slot;notePc:number;noteTick:number;write:Cps1Write}[]};
interface Cps1EffectSequence {voice:number;sequence:true;priority:number;pc?:number;phrase?:number;attenuation?:number;loop:false}
interface Cps1Effect {voice:number;phrase:number;priority:number;loop:boolean;attenuation:number}
interface Cps1Fade {command:0xf8|0xf9|null;speed:number;active:boolean;phase:number;fm?:number;oki?:number;gain?:number}
interface Cps1MusicTempo5 {raw:number;adjust:number;offset:number;effective:number}
interface Cps1Sequencer {
  /** 5.x driver host $FA. Replace the music tempo adjustment (0–255). Zero clears it. */
  setTempoAdjust(value:number):Cps1MusicTempo5;
  /** Driver $F8 fade in, $F9 fade out. Speed 0 clears in 4.25. In 5.x it holds fade-in or drops fade-out gain to zero. */
  fade(command:0xf8|0xf9,speed:number):Cps1Fade;
  /** Driver slots. Use voices 1–4. In 5.x true means queued. Check getState().effects5 for confirmed ownership. */
  effect(voice:1|2|3|4,phrase:number,options?:{priority?:number;loop?:boolean;attenuation?:number}):boolean;
  /** 5.x driver slots. Trigger a finite FM, OKI or mixed score with priority 1–127. */
  triggerSequence(source:Cps1Source|Uint8Array,priority?:number):void;
  /** Stop driver effects on one voice (1–4) or all voices. */
  stopEffects(voice?:1|2|3|4):void;
  /** Start playback. Await startup, then use getState() to inspect progress. */
  play():Promise<void>;
  /** Pause the sequencer and keep its position. */
  pause():void;
  /** Resume a paused sequencer. */
  resume():void;
  /** Stop the sequencer and preserve its trace. */
  stop():void;
  /** Rewind the score and clear the trace. */
  reset():void;
  /** Pause playback before stepping. Advance one logical tick. Returns null when there is no next frame. */
  step():Promise<Cps1Frame|null>;
  /** Pause playback before stepping. Run one instruction and return its frame. */
  stepInstruction():Promise<Cps1Frame|null>;
  /** Inspect playback status, faults and per-track counters. */
  getState():{musicTempo5?:Cps1MusicTempo5;fmEffects5?:{channel:number;priority:number;pc?:number}[];effects5?:(Cps1Effect|Cps1EffectSequence)[];fade?:Cps1Fade;oki?:{savedBusyMask:number|null;busyMask:number;effectMask:number;slots:{priority:number;pending?:boolean;active:Cps1Effect|null;saved:Cps1Effect|null}[]};tick:number|null;status:string;ended:boolean;fault:{slot:string;pc:number;message:string}|null;tracks:Partial<Record<Cps1Slot,Cps1TrackState>>};
  /** Read recent instructions and ordered chip writes. */
  getTrace():{tick:number;timeMs:number;slot:Cps1Slot|'MSM6295'|'Driver';pc:number|null;mnemonic:string;writes:Cps1Write[];commands:number[]}[];
}
/** @deprecated Use Cps1Sequencer. */
type Cps1Song = Cps1Sequencer;
declare const cps1: {sequence:{
  /** Inspect a fresh SF2CE latch fade after N driver updates. Does not change playback. */
  fadeState425(command:0xf8|0xf9,speed:number,updates:number):{active:boolean;phase:number;fm:number;oki:number};
  /** SF2CE 4.25 OKI stop byte for effects ($F2) or music ($F7). Ownership bits V1–V4, not busy bits. Null skips the write. */
  okiStop425(control:0xf2|0xf7,effectMask:number):number|null;
  /** Assemble text or track rows into a mapped binary. Defaults to 4.25 at $4000. */
  build(source:Cps1Source,options?:{version?:Cps1Version;base?:number}):Uint8Array;
  /** Create a sequencer from text, track rows or binary. Call seq.play() to start. */
  create(source:Cps1Source|Uint8Array,options?:Cps1Options):Cps1Sequencer;
  /** Read a Files path or binary. Use const seq = await cps1.sequence.load(path). */
  load(pathOrBytes:string|Uint8Array,options?:Omit<Cps1Options,'sampleBank'>&{sampleBank?:string|Uint8Array}):Promise<Cps1Sequencer>;
}};
/** Repeat an async function by name. Include an awaited beat or sleep. */
declare function liveLoop(name: string, play: () => Promise<void>): void;
/** Wait in beats at the current BPM. Use await. */
declare function beat(beats?: number): Promise<void>;
/** Wait in seconds. Use await. */
declare function sleep(seconds: number): Promise<void>;
/** Set the tempo for beat(). Sequence TEMPO is independent. */
declare function setBpm(bpm: number): void;
/** Stop the named live loop. */
declare function stopLoop(name: string): void;
interface TimedWrite {offsetSeconds:number; register:number; value:number}
interface TimedPlan {version:1; chip:string; referenceSampleRate:number; writes:TimedWrite[]}
interface RecorderTime {atSeconds(seconds:number):this; atSample(sample:number):this}
interface OpmRecorder extends RecorderTime {
  writeRegister(register:number,value:number):this; setPitch(channel:number,kc:number,kf?:number):this;
  setNote(channel:number,note:string|number):this; setFrequency(channel:number,hz:number):this;
  noteOn(channel:number,note:string|number,mask?:number):this; keyOn(channel:number,mask?:number):this;
  keyOff(channel:number):this; setNoise(enabled:boolean,frequency?:number):this;
}
interface OkiRecorder extends RecorderTime {
  write(byte:number):this; play(voice:number,sample:number,attenuation?:number):this; stop(voice:number):this;
}
interface ChipTiming<B> {
  /** Record a timed write plan with the supplied callback. */
  build(record:(b:B)=>void, options?:{referenceSampleRate?:number}):TimedPlan;
  /** Compile a timed plan into ordered register writes. */
  compile(plan:TimedPlan):Promise<TimedWrite[]>;
  /** Schedule a named plan. Optional repeatSeconds sets the loop period. */
  schedule(plan:TimedPlan,options:{name:string; repeatSeconds?:number}):Promise<unknown>;
  /** Cancel a named schedule. */
  clearSchedule(name:string):Promise<unknown>;
}
declare const opm: ChipTiming<OpmRecorder> & {
  /** Load a Files preset on FM channel 0–7. Bank entries start at 0. */
  loadVoice(channel: number, path: string, index?: number): void;
  /** Write a YM2151 register byte. */
  writeRegister(address: number, value: number): void;
  /** Edit operator 0–3 in register order M1, C1, M2, C2 on FM channel 0–7. */
  setOperator(channel: number, operator: number, patch: {dt1?:number, dt2?:number, mul?:number, tl?:number, ks?:number, ar?:number, d1r?:number, d2r?:number, d1l?:number, rr?:number, am?:0 | 1}): void;
  /** Select algorithm 0–7 and optional feedback 0–7. */
  setAlgo(channel: number, algorithm: number, feedback?: number): void;
  /** Enable the left and right outputs independently. */
  setPan(channel: number, left: boolean, right: boolean): void;
  /** Set the note without keying on. */
  setNote(channel: number, note: string | number): void;
  /** Set YM2151 key code and key fraction. */
  setPitch(channel: number, keyCode: number, keyFraction?: number): void;
  /** Set pitch in Hz without keying on. */
  setFrequency(channel: number, hz: number): void;
  /** Set pitch and key on FM channel 0–7. */
  noteOn(channel: number, note: string | number): void;
  /** Key on the selected operators at the current pitch. */
  keyOn(channel: number, mask?: number): void;
  /** Release FM channel 0–7. */
  keyOff(channel: number): void;
  /** Configure noise on the last operator of FM channel 7 (CH8). */
  setNoise(enabled: boolean, frequency?: number): void;
};
declare const oki: ChipTiming<OkiRecorder> & {
  /** Send one MSM6295 command byte. */
  write(command: number): void;
  /** Play a sample on MSM6295 voice 0–3. Attenuation 0 is loudest. */
  play(voice: number, sample: number, attenuation?: number): void;
  /** Stop MSM6295 voice 0–3. */
  stop(voice: number): void;
  /** Mute a voice (0–3) without stopping its decoder. */
  setVoiceMuted(voice: number, muted: boolean): void;
};
`;
