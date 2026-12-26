// SPDX-License-Identifier: BSD-3-Clause
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {frame} from './flow_player.js';

const ranges={all:[0,47],pulse1:[0,4],pulse2:[5,9],wave:[10,14],noise:[15,19],mixer:[20,22],ram:[32,47]};

// Compare by write ordinal, preserving duplicate writes. A missing write can
// shift all subsequent pairs. Only retain a few examples for the UI.
export function compareWrites(calls,{bytes,totalSamples,header},scope='all'){
  const [lo,hi]=ranges[scope];
  const include=r=>r>=lo&&r<=hi;
  function* sequence(){
    for(const [play,writes] of calls.entries()){
      const sample=frame(Math.max(0,play-1));
      for(const [reg,value] of writes)if(include(reg))yield {play,sample,reg,value};
    }
  }
  const expected=sequence();
  const parser=new Ym2612VGM(bytes,{logger:null});
  let sample=0,actualCount=0,expectedCount=0,matched=0;
  const differences=[];
  function pair(a,b){
    if(a)expectedCount++;
    if(b)actualCount++;
    if(a&&b&&a.sample===b.sample&&a.reg===b.reg&&a.value===b.value)matched++;
    else if(differences.length<6)differences.push({index:Math.max(expectedCount,actualCount),a,b});
  }
  for(;;){
    const event=parser.step();
    if(event.type==='end')break;
    if(event.type==='wait')sample+=event.samples;
    else if(event.type==='gameboy-dmg-write'&&include(event.register))
      pair(expected.next().value,{sample,reg:event.register,value:event.value});
  }
  for(const a of expected)pair(a,null);
  return {expectedCount,actualCount,matched,differences,sequenceSamples:frame(calls.length-2),
    vgmSamples:totalSamples,loop:!!header.loopOffset};
}
