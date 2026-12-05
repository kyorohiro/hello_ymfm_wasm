// SPDX-License-Identifier: BSD-3-Clause
import {compileSong} from './pcm-song.mjs';

export const firstSong='first-duet.json';
export const firstScore=JSON.stringify({version:1,ppq:24,bpm:108,tempos:[{tick:48,bpm:84}],tracks:[
  {channel:0,program:0,notes:[{tick:0,duration:40,note:'C3'},{tick:48,duration:40,note:'G2'}]},
  {channel:1,program:2,notes:[{tick:24,duration:12,note:'G4'},{tick:48,duration:18,note:'E4'}]}
]},null,2);
export function validSongName(name) {
  return typeof name==='string' && /^[^/\\:\x00-\x1f]+\.json$/i.test(name) && name.trim()===name;
}
export function parseScore(text) {
  const song=JSON.parse(text);
  compileSong(song);
  return song;
}
