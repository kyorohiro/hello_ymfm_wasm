// SPDX-License-Identifier: BSD-3-Clause
import {fm5Levels,fm5Patch,readFm32Table} from './fm-audition.js';
import {fmBasePitch,fmTargetPitch,previewFmNote} from './fm-note.js';
import {readSongHeader} from './song-header.js';
import {Cps1Track} from './track.js';
import {previewOkiPhrase} from './oki-phrase.js';

// Expand finite control flow off the audio thread. Leave the countdown,
// shared effect tempo and per-slot priority decisions to the audio thread.
export function prepareEffect5(bytes,version,phrases,priority,base=0x4000,fmBank){
  if(!['5.00','5.02'].includes(version))throw Error('Effect sequence requires 5.x');
  const header=readSongHeader(bytes,{version,base});
  priority??=header.flags||1;
  if(!Number.isInteger(priority)||priority<1||priority>127)
    throw RangeError('Expected sequence priority 1–127');
  const hasFm=header.tracks.some(t=>t.slot.startsWith('FM'));
  if(hasFm && header.tracks.some(t=>t.slot.startsWith('OKI')))
    throw Error('Use separate FM and OKI effect sequences');
  const records=hasFm && fmBank && readFm32Table(fmBank);
  let budget=4096;
  const tracks=header.tracks.map(({slot,entry})=>{
    const fm=slot.startsWith('FM');
    if(fm&&!records)throw Error('Expected an FM bank or OKI1–4 only');
    const index=Number(slot.slice(fm?2:3))-1;
    const track=new Cps1Track(bytes,{version,slot,entry,base});
    const events=[];
    while(!track.ended){
      let tempo;
      const writes=[];
      while(track.ready){
        if(--budget<0)throw Error('Use a finite effect sequence of at most 4096 instructions');
        const row=track.stepInstruction();
        const state=track.getState();
        if(row.mnemonic==='TEMPO')tempo=state.tempoRaw;
        if(fm){
          if(['PORTAMENTO','GLOBAL_TRANSPOSE','VIB_DEPTH','VIB_RATE','VIB_FLAGS'].includes(row.mnemonic))
            throw Error('FM effect sequence does not yet support '+row.mnemonic);
          if(row.mnemonic==='INSTR'){
            const record=records[state.instrument];
            if(!record)throw Error('Missing FM effect instrument '+state.instrument);
            if(record[1])throw Error('Shared LFO is not supported for FM effects yet');
            writes.push(...fm5Patch(index,record).writes);
          }
        }
        if(row.durationTicks!==undefined || track.ended){
          const event={pc:row.pc,next:state.pc,tempo,wait:(row.durationTicks??0)*256,end:track.ended};
          if(fm)event.writes=writes;
          if(fm && row.mnemonic==='NOTE'){
            const record=records[state.instrument];
            if(!record)throw Error('Select INSTR before the first FM effect NOTE');
            if(state.volume>127)throw Error('Use VOL 0–127 for FM effects');
            const pitch=fmBasePitch(state,0,version);
            const target=fmTargetPitch(pitch,(state.bendRaw<<24)>>24,version);
            const note=previewFmNote(index,state,target,row.fmTiePending,(record[0]>>3)&15,undefined,version);
            writes.push(...fm5Levels(index,record,state.volume??0,undefined,true),...note.writes);
            event.gate=state.noteFlags&64 ? 0 : state.gateFactor;
          }else if(!fm && row.mnemonic==='NOTE'&&!row.okiPreview?.tied){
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
    return {index,events,fm};
  });
  return {priority,tracks:tracks.filter(t=>!t.fm),fm:tracks.filter(t=>t.fm)};
}
