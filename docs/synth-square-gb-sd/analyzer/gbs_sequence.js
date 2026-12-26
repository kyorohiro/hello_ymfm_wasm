// SPDX-License-Identifier: BSD-3-Clause
import {createGbsDriver,readGbsHeader} from '../../vgm_analyzer/gbs/driver.js';
import {disassemble,songEntry} from '../sequence.js';

// CPU addresses preceding the shared byte reader, calibrated with synthetic
// sequences. Match only the two GBS revisions documented in PROBES.md.
const revisions=new Map([
  ['a5d70a45b47108ff9f9617f8f09a1ff86557f3bf2c381cd16c218a236bc4eb38',
    {profile:'ffa',title:'Final Fantasy Adventure',table:0x4a12,fetch:0x47df,sites:[0x44f8,0x42a1,0x467e]}],
  ['cb02d92726f46f42c01a2d86310a8912b10783f0309725f669479d643dc9b4ae',
    {profile:'ffl2',title:'Final Fantasy Legend II',table:0x49f5,fetch:0x47c3,sites:[0x44e2,0x4297,0x4662]}]
]);

export function observeSequence(bytes,track,digest){
  const revision=revisions.get(digest);
  if(!revision)return {next:createGbsDriver(bytes,track),sequence:()=>null};
  const {profile,title,table,fetch,sites}=revision;
  const {load,count}=readGbsHeader(bytes);
  const at=a=>112+a-load;
  const history=new Uint16Array(16),events=[],first=[];
  let cursor=0,call=0;
  const run=createGbsDriver(bytes,track,{onRomRead(address){
    if(history[(cursor-1)&15]===fetch){
      const from=history[(cursor-10)&15];
      const channel=history[(cursor-8)&15]===sites[1]?2:from===sites[0]?1:from===sites[2]?3:0;
      if(channel&&events.length<50000){
        first[channel]??=address;
        events.push({call,address,channel});
      }
    }
    history[cursor++&15]=address;
  }});
  return {
    next(){const out=run();call++;return out;},
    sequence(){
      const slot=Array.from({length:count},(_,i)=>songEntry(bytes,at(table)+6*i))
        .findIndex(entry=>[1,2,3].every(ch=>entry['ch'+ch]===first[ch]));
      if(slot<0)return null;
      return {title,slot:slot+1,profile,events};
    }
  };
}

export function describeInstruction(bytes,load,profile,{channel,address}){
  const start=112+address-load;
  if(start<112||start>=bytes.length)return null;
  // Only decode the fetched command. Bytes following a branch need not be code.
  const row=disassemble(bytes.subarray(start,Math.min(bytes.length,start+4)),channel,profile,1)[0];
  return row;
}

// Link actual fetches before filtering or paging. A missing successor can
// mean the observation window ended, including in the middle of a loop.
export function linkFetches(events,exclusiveCall){
  const previous=[],linked=[];
  for(const event of events){
    if(event.call>=exclusiveCall)break;
    const prior=previous[event.channel];
    if(prior)prior.next=event.address;
    const row={...event};
    previous[event.channel]=row;
    linked.push(row);
  }
  return linked;
}
