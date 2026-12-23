# Tetorica CPS1 Synth

Use Code for JavaScript in a worker with top-level await. Use Sequencer for .seq text. Keep the two languages separate. The examples use the default cassette and driver 4.25.

opm uses channels 0–7 and oki uses voices 0–3. Sequence slots are FM1–FM8 and OKI1–OKI4. seq is a local variable holding the Cps1Sequencer returned by cps1.sequence.create() or await cps1.sequence.load().

Use only the declared globals. No DOM or imports. Host calls such as seq.fade are JavaScript operations, not track opcodes. Use an explicit driver version when targeting a different revision.

## Play the chips directly

```js
opm.noteOn(0, 'C4');
oki.play(0, 0, 2);
await sleep(0.25);
opm.keyOff(0);
oki.stop(0);
```

## Play a Files score in Code

```js
const seq = await cps1.sequence.load('/sequences/duet.seq');
await seq.play();
await sleep(0.45);
console.log(seq.getState());
```

## Sequencer

Use ;; for comments and put labels on separate lines. NOTE takes a pitch code and a duration selector, not MIDI pitch and ticks. Duration selectors 1–7 index the rows below in ticks. Zero waits have driver-specific timing.

```text
TRACK FM1
    INSTR 0
    VOL 127
    GATE 255
riff:
    NOTE 13, 1
    REST 2
    LOOP 0, 1, riff
    END
```

## Commands by driver revision

- **TRACK FM1–FM8 or OKI1–OKI4** (Directive) — Start a track with its own labels. [all]
- **NOTE note 1–31, duration 1–7** ($21–$FF except REST) — Play a note. Duration selects a table entry, in ticks. [all]
- **REST duration 1–7** ($20, $40, $60, $80, $A0, $C0, $E0) — Wait using the active duration table. [all]
- **TOGGLE_TABLE** ($00) — Switch between standard and triplet lengths for subsequent notes and rests. [all]
- **TOGGLE_TIE** ($01) — Toggle the tie flag. FM tracks keep the next NOTE legato. OKI skips retrigger once in 1941, repeatedly in SF2CE and 5.x until cleared. [all]
- **NEXT_TABLE** ($02) — Use the dotted table for one NOTE or REST. With triplets active, 5.x uses table 3 instead. In SF2CE and 5.x, dotted selectors 1 and 7 wait one driver update. [all]
- **TOGGLE_OCTAVE** ($03) — Toggle octave flag bit 3. [all]
- **NOTE_STATE byte 0–255** ($04) — Mask the old note flags with $97 and merge this byte. [all]
- **TEMPO increment 0–65535** ($05) — Units of 1/256 tick per audition clock update (5.x 62.422 Hz, earlier previews 62.5 Hz). [all]
- **GATE factor 0–255** ($06) — FM through 4.25 rounds down to ticks and releases GATE 0 on the next update. 5.x multiplies the fractional wait by factor/256. Zero disables timed release. No timed OKI stop in 1941, SF2CE or 5.x. [all]
- **VOL byte 0–255** ($07) — V2.00 writes TL immediately. 3.50, 4.25 and 5.x use 0–127 for carrier TL at NOTE. Driver slots use 0–8 for OKI at default master (8 loudest). [all]
- **INSTR index 0–255** ($08) — Select an instrument within this track. [all]
- **OCTAVE byte 0–255** ($09) — Select the FM octave. 2.00, 3.50 and 4.25 store the semitone offset separately. [all]
- **GLOBAL_TRANSPOSE byte 0–255** ($0A) — Signed semitones for all FM tracks. $FF means −1. [all]
- **TRANSPOSE byte 0–255** ($0B) — Signed track transpose. $FF means −1 semitone. [all]
- **BEND byte 0–255** ($0C) — FM tracks apply signed 1/256-semitone units at the next NOTE. 128 lowers pitch by half a semitone. [all]
- **PORTAMENTO byte 0–255** ($0D) — FM tracks slide by twice the rate in fractional pitch units per driver update. A rest skips one step. 0 disables the slide. 5.x wraps the doubled rate to a byte, so 128 also disables it. [all]
- **LOOP slot 0–3, count 0–255, label or address** ($0E, $0F, $10, $11) — Repeat from a local target. 5.x uses a 16-bit relative target. [all]
- **LOOP_BREAK slot 0–3, note state 0–255, label or address** ($12, $13, $14, $15) — At counter 1, clear the slot, merge note flags and jump. [all]
- **GOTO label or address** ($16) — Jump to a local label or 16-bit address. [all]
- **END** ($17) — End this track. [all]
- **PAN byte 0–255** ($18) — 1941 FM: 0 mute, 64 left, 128 right, 192 both. Low bits OR into feedback/algorithm. 1941 OKI1–4 write FM1–4 pitch. 3.50, 4.25 and 5.x skip this operand. [all]
- **SKIP_BYTE byte 0–255** ($19) — 2.00 and 5.x consume the $19 operand without a sound change. [2.00, 5.00, 5.02]
- **DB byte 0–255, …** (Directive) — Insert raw bytes into the track. [all]
- **PRIORITY 0–127** (Directive) — 3.50 header before TRACK. 0 selects music, 1–127 select priority effects. Changes FM master attenuation. [3.50]
- **TL_BIAS byte 0–255** ($19) — 3.50 and 4.25 FM operator level offset on NOTE, weighted by the patch. 4.25 OKI skips the byte. [3.50, 4.25]
- **MASTER_VOL byte 0–255** ($1A) — 3.50, 4.25 and 5.x share this level across tracks. Next FM attack adjusts carrier TL. Driver slots also apply it to OKI starts. [3.50, 4.25, 5.00, 5.02]
- **LOOP.L slot 0–3, count 0–255, label or address** ($0E, $0F, $10, $11) — Alias for LOOP in 5.x. [5.00, 5.02]
- **VIB_DEPTH byte 0–255** ($1B) — 5.x software vibrato depth table index (low 7 bits). [5.00, 5.02]
- **VIB_RATE byte 0–255** ($1D) — 5.x software vibrato phase increment. [5.00, 5.02]
- **VIB_FLAGS byte 0–255** ($1E) — 5.x clears bit 0 then ORs the full operand into the flags. [5.00, 5.02]
- **SKIP_1C byte 0–255** ($1C) — 5.x skips one operand at $1C. No tremolo in the measured handler. [5.00, 5.02]
- **SKIP_1F byte 0–255** ($1F) — 5.x skips one operand at $1F. [5.00, 5.02]

## Duration selectors 1–7

```text
Standard · 3 6 12 24 48 96 192
Triplet · 2 4 8 16 32 64 128
Dotted · 0 9 18 36 72 144 0
Triplet + dotted · 36 60 84 36 60 84 108 (last row only in 5.x)
```

## Code type definitions

```ts
// SPDX-License-Identifier: BSD-3-Clause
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
```
