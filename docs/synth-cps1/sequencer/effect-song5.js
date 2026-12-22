// SPDX-License-Identifier: BSD-3-Clause
import {readSongHeader} from './song-header.js';
import {Cps1Track} from './track.js';
import {previewOkiPhrase} from './oki-phrase.js';

// Expand finite control flow off the audio thread. Leave the countdown,
// shared effect tempo and per-slot priority decisions to the audio thread.
export function prepareEffect5(bytes,version,phrases,priority,base=0x4000){
  if(!['5.00','5.02'].includes(version))throw Error('Effect sequence requires 5.x');
  const header=readSongHeader(bytes,{version,base});
  priority??=header.flags||1;
  if(!Number.isInteger(priority)||priority<1||priority>127)
    throw RangeError('Expected sequence priority 1–127');
  let budget=4096;
  const tracks=header.tracks.map(({slot,entry})=>{
    if(!slot.startsWith('OKI'))throw Error('Effect sequence supports OKI1–4 only');
    const track=new Cps1Track(bytes,{version,slot,entry,base});
    const events=[];
    while(!track.ended){
      let tempo;
      while(track.ready){
        if(--budget<0)throw Error('Use a finite effect sequence of at most 4096 instructions');
        const row=track.stepInstruction();
        const state=track.getState();
        if(row.mnemonic==='TEMPO')tempo=state.tempoRaw;
        if(row.durationTicks!==undefined || track.ended){
          const event={pc:row.pc,next:state.pc,tempo,wait:(row.durationTicks??0)*256,end:track.ended};
          if(row.mnemonic==='NOTE'&&!row.okiPreview?.tied){
            event.phrase=previewOkiPhrase(version,state).phrase;
            if(!phrases.includes(event.phrase))throw Error('Empty OKI phrase '+event.phrase);
            event.volume=state.volume??0;
            if(event.volume>8)throw RangeError('Use VOL 0–8 for an OKI effect sequence');
          }
          events.push(event);
          break;
        }
      }
      while(track.wait)track.advanceTick();
    }
    return {index:Number(slot.slice(3))-1,events};
  });
  return {priority,tracks};
}
