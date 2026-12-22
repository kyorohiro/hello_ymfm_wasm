// SPDX-License-Identifier: BSD-3-Clause
export const cps1Declarations = () => `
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
interface Cps1Song {
  /** 5.x driver host $FA. Replace the music tempo adjustment (0–255). Zero clears it. */
  setTempoAdjust(value:number):Cps1MusicTempo5;
  /** Driver $F8 fade in, $F9 fade out. Speed 0 clears in 4.25. In 5.x it holds fade-in or drops fade-out gain to zero. */
  fade(command:0xf8|0xf9,speed:number):Cps1Fade;
  /** Driver slots. In 5.x true means queued. Check getState().effects5 for confirmed ownership. */
  effect(voice:1|2|3|4,phrase:number,options?:{priority?:number;loop?:boolean;attenuation?:number}):boolean;
  /** 5.x driver slots. Trigger a finite FM-only or OKI-only score with priority 1–127. */
  triggerSequence(source:Cps1Source|Uint8Array,priority?:number):void;
  stopEffects(voice?:1|2|3|4):void;
  play():Promise<void>; pause():void; resume():void; stop():void; reset():void;
  step():Promise<Cps1Frame|null>;
  stepInstruction():Promise<Cps1Frame|null>;
  getState():{musicTempo5?:Cps1MusicTempo5;fmEffects5?:{channel:number;priority:number;pc?:number}[];effects5?:(Cps1Effect|Cps1EffectSequence)[];fade?:Cps1Fade;oki?:{savedBusyMask:number|null;busyMask:number;effectMask:number;slots:{priority:number;pending?:boolean;active:Cps1Effect|null;saved:Cps1Effect|null}[]};tick:number|null;status:string;ended:boolean;fault:{slot:string;pc:number;message:string}|null;tracks:Partial<Record<Cps1Slot,Cps1TrackState>>};
  getTrace():{tick:number;timeMs:number;slot:Cps1Slot|'MSM6295'|'Driver';pc:number|null;mnemonic:string;writes:Cps1Write[];commands:number[]}[];
}
declare const cps1: {sequence:{
  /** Inspect a fresh SF2CE latch fade after N driver updates. Does not change playback. */
  fadeState425(command:0xf8|0xf9,speed:number,updates:number):{active:boolean;phase:number;fm:number;oki:number};
  /** SF2CE 4.25 OKI stop byte for effects ($F2) or music ($F7). Ownership bits V1–V4, not busy bits. Null skips the write. */
  okiStop425(control:0xf2|0xf7,effectMask:number):number|null;
  build(source:Cps1Source,options?:{version?:Cps1Version;base?:number}):Uint8Array;
  create(source:Cps1Source|Uint8Array,options?:Cps1Options):Cps1Song;
  load(pathOrBytes:string|Uint8Array,options?:Omit<Cps1Options,'sampleBank'>&{sampleBank?:string|Uint8Array}):Promise<Cps1Song>;
}};
declare function liveLoop(name: string, play: () => Promise<void>): void;
declare function beat(beats?: number): Promise<void>;
declare function sleep(seconds: number): Promise<void>;
declare function setBpm(bpm: number): void;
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
  build(record:(b:B)=>void, options?:{referenceSampleRate?:number}):TimedPlan;
  compile(plan:TimedPlan):Promise<TimedWrite[]>;
  schedule(plan:TimedPlan,options:{name:string; repeatSeconds?:number}):Promise<unknown>;
  clearSchedule(name:string):Promise<unknown>;
}
declare const opm: ChipTiming<OpmRecorder> & {
  loadVoice(channel: number, path: string, index?: number): void;
  writeRegister(address: number, value: number): void;
  setOperator(channel: number, operator: number, patch: {dt1?:number, dt2?:number, mul?:number, tl?:number, ks?:number, ar?:number, d1r?:number, d2r?:number, d1l?:number, rr?:number, am?:0 | 1}): void;
  setAlgo(channel: number, algorithm: number, feedback?: number): void;
  setPan(channel: number, left: boolean, right: boolean): void;
  setNote(channel: number, note: string | number): void;
  setPitch(channel: number, keyCode: number, keyFraction?: number): void;
  setFrequency(channel: number, hz: number): void;
  noteOn(channel: number, note: string | number): void;
  keyOn(channel: number, mask?: number): void;
  keyOff(channel: number): void;
  setNoise(enabled: boolean, frequency?: number): void;
};
declare const oki: ChipTiming<OkiRecorder> & {
  write(command: number): void;
  play(voice: number, sample: number, attenuation?: number): void;
  stop(voice: number): void;
  setVoiceMuted(voice: number, muted: boolean): void;
};
`;
