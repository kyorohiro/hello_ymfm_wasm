// SPDX-License-Identifier: BSD-3-Clause
import {compileSong} from './pcm-song.mjs';

export const firstSong='first-duet.json';
export const firstScore=JSON.stringify({version:1,ppq:24,bpm:108,tempos:[{tick:48,bpm:84}],tracks:[
  {channel:0,program:0,notes:[{tick:0,duration:40,note:'C3'},{tick:48,duration:40,note:'G2'}]},
  {channel:1,program:2,notes:[{tick:24,duration:12,note:'G4'},{tick:48,duration:18,note:'E4'}]}
]},null,2);
export const bassSong='bass-and-hit.json',hitSong='kick-hit.json';
export const factorySongs={
  [firstSong]:firstScore,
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
