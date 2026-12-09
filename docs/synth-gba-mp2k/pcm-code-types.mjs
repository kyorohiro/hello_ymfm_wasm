// SPDX-License-Identifier: BSD-3-Clause
export const mp2kDeclarations = Array.from({length:16},(_,i)=>
  'declare const CH'+(i+1)+': '+i+';'
).join('\n') + `
declare function liveLoop(name:string,callback:()=>Promise<void>):void;
declare function sleep(seconds:number):Promise<void>;
declare function useSoundChip(name:"mp2k"):Promise<Mp2k>;
interface Mp2kEnvelope { attack:number; decay:number; sustain:number; release:number }
interface Mp2kSongNote {
  tick:number; duration:number; note:string|number; tie?:boolean; velocity?:number; priority?:number;
}
type Mp2kLiveChange =
  | {control:"volume"|"pan"|"bend"|"bendRange"|"keyShift"|"tune";value:number}
  | {control:"pitchLfo";value:{speed:number;depth:number;target?:"pitch"|"pan"|"volume";delay?:number}}
  | {control:"pseudoEcho";value:{level:number;frames:number}};
type Mp2kSongChange = {tick:number} & (Mp2kLiveChange |
  {control:"bank"|"program"|"velocity"|"priority";value:number});
type Mp2kSong = Mp2kScore | Mp2kArrangement | {version:1; bpm?:number; bank?:number; previewTicks?:number; commandTracks:string[]};
interface Mp2kScore {
  version:1; ppq?:number; bpm?:number; endTick?:number;
  tempos?:{tick:number;bpm:number}[];
  tracks:{channel:number;bank?:number;program?:number;changes?:Mp2kSongChange[];notes:Mp2kSongNote[]}[];
}
interface Mp2kArrangement {
  version:1; ppq?:number; bpm?:number;
  patterns:Record<string,Pick<Mp2kScore,"tracks"|"endTick"|"tempos">>;
  order:({call:string;repeat?:number}|{label:string}|{jump:string}|{end:true})[];
}
type Mp2kEvent = ({frame:number; track:number} & Mp2kLiveChange) | Mp2kNoteEvent;
interface Mp2kNoteEvent {
  frame:number; track:number; note:string|number;
  bank?:number; program?:number;
  noteId?:number; off?:boolean; inspect?:boolean; priority?:number; velocity?:number;
}
interface Mp2k {
  noteOn(track:number,note:string|number,options?:{priority?:number;velocity?:number}):number;
  noteOff(track:number,note?:string|number):void;
  setProgram(track:number,bank:number,program:number):void;
  storeProgram(track:number,bank:number,program:number):void;
  setPreset(track:number,path:string|null,options?:{playbackRate?:"pitched"|"fixed";release?:number;show?:boolean}):void;
  setSquare1(track:number,duty?:0|1|2|3,adsr?:Mp2kEnvelope,sweep?:number):void;
  setSquare2(track:number,duty?:0|1|2|3,adsr?:Mp2kEnvelope):void;
  setWave(track:number,shape?:"stairs"|"triangle"|number[],adsr?:Mp2kEnvelope):void;
  setNoise(track:number,width?:7|15,adsr?:Mp2kEnvelope):void;
  setVolume(track:number,value:number):void;
  setPan(track:number,value:number):void;
  setPitchBend(track:number,value:number):void;
  setKeyShift(track:number,semitones:number):void;
  setTune(track:number,unitsOf64thSemitone:number):void;
  setBendRange(track:number,value:number):void;
  setVolumeLfo(track:number,speed:number,depth:number,delay?:number):void;
  setPanLfo(track:number,speed:number,depth:number,delay?:number):void;
  setPitchLfo(track:number,speed:number,depth:number):void;
  setPseudoEcho(track:number,level:number,frames:number):void;
  setPcmMaster(value:number):void;
  setReverb(depth:number):void;
  setVoiceLimit(count:1|2|3|4|5|6|7|8|9|10|11|12):void;
  readSong(path:string):Mp2kSong;
  /** Validate the score and convert musical ticks to sound updates. */
  compileNativeScore(song:Mp2kSong):{bytes:Uint8Array;initialTempo:number;endFrame:number};
  /** ZIP entries for the score, resolved voices and signed PCM sample data. */
  compileNativeBundle(song:Mp2kSong,effect?:Mp2kSong):Record<string,Uint8Array>;
  compileSong(song:Mp2kSong):{events:Mp2kEvent[];endFrame:number;loop?:{index:number;duration:bigint;denominator:bigint;times:bigint[]}};
  playEffect(song:Mp2kSong):Promise<{frame:number;voice:number}[]>; stopEffect():void;
  stopSong():void; pauseSong():void; resumeSong():void; replaySong():void; seekSong(update:number):void;
  playSong(song:Mp2kSong):Promise<{frame:number;voice:number}[]>;
  /** Schedule ascending sound updates starting at zero. Inspected events report their voice. */
  scheduleNotes(events:Mp2kEvent[],endFrame?:number):Promise<{frame:number;voice:number}[]>;
}
`;
