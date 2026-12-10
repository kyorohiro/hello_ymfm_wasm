// SPDX-License-Identifier: BSD-3-Clause
import {compileSong} from './pcm-song.mjs';

export const starterCommandSong='held-duet.json';
export const firstSong='first-duet.json';
export const firstScore=JSON.stringify({version:1,ppq:24,bpm:108,tempos:[{tick:48,bpm:84}],tracks:[
  {channel:0,program:0,notes:[{tick:0,duration:40,note:'C3'},{tick:48,duration:40,note:'G2'}]},
  {channel:1,program:2,notes:[{tick:24,duration:12,note:'G4'},{tick:48,duration:18,note:'E4'}]}
]},null,2);
export const bassSong='bass-and-hit.json',hitSong='kick-hit.json';
// Both sounds use program 0. A bank change affects the next attack while
// notes already allocated to a PCM voice keep their sample.
function grooveBar(firstHits,secondHits) {
  const notes=[],changes=[];
  for (const [tick,pitch,hits] of [[0,'C2',firstHits],[48,'G2',secondHits]]) {
    changes.push({tick,control:'bank',value:1});
    notes.push({tick,duration:44,note:pitch,velocity:105});
    changes.push({tick:tick+hits[0],control:'bank',value:7});
    for (const [i,offset] of hits.entries())
      notes.push({tick:tick+offset,duration:5,note:'C4',velocity:i===0?120:88});
  }
  return {endTick:96,tracks:[{channel:0,bank:1,program:0,changes,notes}]};
}
export const factorySongs={
  [firstSong]:firstScore,
  [starterCommandSong]:JSON.stringify({version:1,bpm:104,previewTicks:144,commandTracks:[
    ';; Hold C and G together.\nVOICE 0\nVOL 96\nTIE Cn3, v096\nTIE Gn3, v080\nW24\nPAN 40\nW24\nEOT Gn3  ;; Release G while C keeps playing.\nVOL 72\nW48\nEOT Cn3\nW48\nFINE'
  ]},null,2),
  'gate-length.json':JSON.stringify({version:1,bpm:80,previewTicks:96,commandTracks:[
    ';; Same C every 24 ticks. Listen to the space after each release.\nVOICE 0\nN12 Cn3, v096, gtp0\nW24\nN12 Cn3, v096, gtp1\nW24\nN12 Cn3, v096, gtp2\nW24\nN12  ;; Back to 12 ticks\nW24\nFINE'
  ]},null,2),
  'note-memory.json':JSON.stringify({version:1,bpm:108,previewTicks:144,commandTracks:[
    'VOICE 0\nN12 Cn3, v096\nW18\nPATT riff\nTIE  ;; Hold the last G at v048.\nW36\nEOT\nFINE\nriff:\nN12 En3  ;; Keep v096 from the caller.\nW18\nN12 Gn3, v048\nW18\nN12  ;; Repeat G at v048.\nW18\nPEND'
  ]},null,2),
  'priority-duet.json':JSON.stringify({version:1,bpm:108,previewTicks:192,commandTracks:[
    ';; Setting > PCM voices = 1. Listen for the high C on the second pass.\nVOICE 0\nW24\nPRIO 7\nN12 Cn4, v096\nW96\nPRIO 9\nN12 Cn4, v096\nW48\nFINE',
    'VOICE 0\nPRIO 8\nN72 Cn2, v096\nW96\nN72 Cn2, v096\nW72\nFINE'
  ]},null,2),
  'delayed-pan.json':JSON.stringify({version:1,bpm:120,previewTicks:192,commandTracks:[
    ';; Compare immediate stereo motion with a delayed start.\nVOICE 0\nVOL 96\nPAN 64\nLFOS 8\nMOD 40\nMODT 2\nLFODL 0\nN36 Cn3, v096\nW48\nLFODL 16  ;; Sound updates after each attack\nN36 Cn3, v096\nW48\nN06 Cn3, v096  ;; Released before the delay expires\nW24\nN48 Cn3, v096\nW48\nFINE'
  ]},null,2),
  'held-lfo-targets.json':JSON.stringify({version:1,bpm:108,previewTicks:216,commandTracks:[
    'VOICE 0\nVOL 80\nPAN 64\nTIE Gn3, v096\nLFOS 12\nMOD 24\nMODT 0  ;; Vibrato\nW48\nMODT 1  ;; Tremolo\nW48\nMODT 2  ;; Stereo pan\nW48\nMODT 0  ;; Back to vibrato\nW48\nMOD 0\nW12\nEOT Gn3\nFINE'
  ]},null,2),
  'held-lead-bend.json':JSON.stringify({version:1,bpm:108,previewTicks:144,commandTracks:[
    ';; Bass stays on C.\nVOICE 0\nVOL 72\nTIE Cn2, v096\nW96\nEOT Cn2\nW48\nFINE',
    ';; Bend the held G up to A and back.\nVOICE 0\nVOL 96\nBENDR 4\nTIE Gn3, v096\nW24\nBEND +16\nW12\nBEND +32\nW06\nLFOS 16\nMOD 8  ;; Add vibrato to the held A.\nW12\nMOD 0  ;; Return to steady A.\nW06\nBEND +16\nW12\nBEND 0\nW24\nEOT Gn3\nW48\nFINE'
  ]},null,2),
  'pattern-calls.json':JSON.stringify({version:1,bpm:120,bank:0,previewTicks:192,commandTracks:[
    'VOICE 0\nVOL 96\nN36 Cn3, v096\nW48\nN36 En3, v096\nW48\nN72 Gn3, v096\nW96\nFINE',
    'VOICE 0\nVOL 72\nPATT riff\nN18 En2, v096\nW24\nPATT riff\nN36 Gn2, v096\nW48\nFINE\nriff:\nN12 Cn2, v088\nW24\nPEND'
  ]},null,2),
  'held-keyshift-tune.json':JSON.stringify({version:1,bpm:120,previewTicks:144,commandTracks:[
    ';; Shift the held C up an octave, then sharpen by half a semitone.\nVOICE 0\nTIE Cn3, v096\nW24\nKEYSH +12\nW24\nTUNE +32\nW24\nEOT Cn3\nW06\nN18 Cn3, v096  ;; The next C inherits both settings.\nW24\nKEYSH 0\nTUNE 0\nN24 Cn3, v096\nW24\nFINE'
  ]},null,2),
  'tempo-relay.json':JSON.stringify({version:1,previewTicks:385,commandTracks:[
    'riff:\nTEMPO 75\nN36 Cn2, v096\nW07\nTEMPO 45\nW11\nTEMPO 120\nW13\nTEMPO 75\nW17\nREPT 8, riff\nFINE',
    'hits:\nW07\nN03 Cn4, v100\nW11\nN03\nW13\nN03\nW05\nN03\nW12\nREPT 8, hits\nFINE'
  ]},null,2),
  'tempo-riff.json':JSON.stringify({version:1,previewTicks:192,commandTracks:[
    ';; Repeat the bass through both tempo changes.\nVOICE 0\nVOL 72\nriff:\nN12 Cn2, v096\nW18\nN04 Gn2, v080\nW06\nREPT 8, riff\nFINE',
    'TEMPO 75  ;; 150 BPM for both tracks\nVOICE 0\nTIE Gn3, v096\nW48\nTEMPO 45  ;; Hold G while the bass slows to 90 BPM.\nW48\nEOT Gn3\nN48 En3, v096\nW48\nTEMPO 75\nN36 Cn3, v096\nW48\nFINE'
  ]},null,2),
  'repeat-duet.json':JSON.stringify({version:1,bpm:80,previewTicks:48,commandTracks:[
    'VOICE 0\nVOL 96\nriff:\nN03 Cn2, v096\nW06\nREPT 4, riff  ;; Four passes in total.\nN03 Gn2, v096\nW06\nFINE',
    'VOICE 0\nVOL 96\nW02\nN03 Cn4, v096\nW08\nN03 En4, v096\nW08\nN03 Gn4, v096\nW08\nFINE'
  ]},null,2),
  'track-jump.json':JSON.stringify({version:1,bpm:120,bank:0,previewTicks:384,commandTracks:[
    'VOICE 0\nVOL 96\nN36 Cn3, v096\nW48\nN36 En3, v096\nW48\nN36 Gn3, v096\nW48\nN72 Cn4, v096\nW96\nFINE',
    'VOICE 0\nVOL 72\nriff:\nN18 Cn2, v096\nW24\nN12 Gn2, v088\nW24\nGOTO riff'
  ]},null,2),
  'bank-switch-groove.json':JSON.stringify({version:1,ppq:24,bpm:112,
    patterns:{downbeat:grooveBar([12,30],[12]),pickup:grooveBar([6,24],[18,36])},
    order:[{label:'groove'},{call:'downbeat'},{call:'pickup'},{jump:'groove'}]},null,2),
  'last-beat-rest.json':JSON.stringify({version:1,ppq:24,bpm:120,patterns:{
    verse:{endTick:192,tempos:[{tick:96,bpm:90}],tracks:[
      {channel:0,bank:1,program:0,notes:[36,43,39,36].map((note,i)=>({tick:i*48,note,duration:i===3?24:40}))},
      {channel:1,bank:7,program:0,notes:[0,36,72,96,132,156].map(tick=>({tick,note:60,duration:6}))}
    ]}
  },order:[{label:'start'},{call:'verse'},{jump:'start'}]},null,2),
  [bassSong]:JSON.stringify({version:1,ppq:24,bpm:112,tracks:[{channel:0,bank:1,program:0,
    changes:[{tick:0,control:'pan',value:40}],notes:[36,36,43,39,36,43,41,36].map((note,i)=>(
      {tick:i*48,duration:46,note,velocity:110}))}]},null,2),
  [hitSong]:JSON.stringify({version:1,ppq:24,bpm:112,tracks:[{channel:0,bank:7,program:0,
    changes:[{tick:0,control:'pan',value:88}],notes:[{tick:0,duration:12,note:60,velocity:124}]}]},null,2)
};
export function validSongName(name) {
  return typeof name==='string' && /^[^/\\:\x00-\x1f]+\.json$/i.test(name) && name.trim()===name;
}
export function parseScore(text) {
  const song=JSON.parse(text);
  compileSong(song);
  return song;
}
