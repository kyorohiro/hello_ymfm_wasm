// SPDX-License-Identifier: BSD-3-Clause
import {sequence} from './sequence_files.js';
import {tableSet} from './table_files.js';
import {traceFlow} from './flow.js';
import {assemble} from './sequence_text.js';
import {prepareSequence} from './sequence_vgm.js';

function bytes(text){
  const words=text.trim().split(/\s+/);
  if(words.some(w=>!/^[a-f\d]{2}$/i.test(w)))throw Error('Enter space-separated hex bytes.');
  return Uint8Array.from(words,w=>parseInt(w,16));
}

export function prepareSavedSequence(draft,values){
  const song=sequence(draft.name,draft);
  if(!song.base)throw Error('Enter a hex start address.');
  const tracks=[];
  const tables=tableSet('Editor',values);
  const settings={volume:{address:0x5100,bytes:bytes(tables.volume)},
    vibrato:{address:0x5200,bytes:bytes(tables.vibrato)}};
  for(const channel of [2,1,3]){
    const track=song.tracks[channel-1];
    if(!track.enabled)continue;
    const base=channel===2?parseInt(song.base,16):channel===1?0x5300:0x5400;
    if(channel===3)settings.wave={address:0x5500,bytes:bytes(tables.wave)};
    try{
      const data=track.hex===null?assemble(track.text,channel,base):bytes(track.hex);
      tracks.push({channel,bytes:data,base,...traceFlow(data,base,channel,song.profile)});
    }catch(error){throw Error('CH'+channel+' · '+error.message);}
  }
  const reads=[];
  return {tracks,reads,calls:prepareSequence(tracks,settings,reads)};
}

export function compileSavedSequence(draft,values){
  return prepareSavedSequence(draft,values).calls;
}
