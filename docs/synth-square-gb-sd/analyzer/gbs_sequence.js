// SPDX-License-Identifier: BSD-3-Clause
import {createGbsDriver,readGbsHeader} from '../../vgm_analyzer/gbs/driver.js';
import {disassemble,songEntry} from '../sequence.js';

import {legendReaders,legendObserver,legendInstruction} from './legend.js';
// CPU addresses preceding the shared byte reader, calibrated with synthetic
// sequences. Match only measured revisions.
const revisions=new Map([
  ['4871c8182f4134a1597425a49aa3b851bc925c6532e846fd27c29bfa1cd3fae8',
    {profile:'ffl1',title:'The Final Fantasy Legend',...legendReaders.ffl1}],
  ['eb5396b389b0ac9030be5cfd23c0691f3e6380d511bb5b2fe1030ca30a6561e5',
    {profile:'ffl3',title:'Final Fantasy Legend III',...legendReaders.ffl3}],
  ['a5d70a45b47108ff9f9617f8f09a1ff86557f3bf2c381cd16c218a236bc4eb38',
    {profile:'ffa',title:'Final Fantasy Adventure',table:0x4a12,fetch:0x47df,sites:[0x44f8,0x42a1,0x467e]}],
  ['cb02d92726f46f42c01a2d86310a8912b10783f0309725f669479d643dc9b4ae',
    {profile:'ffl2',title:'Final Fantasy Legend II',table:0x49f5,fetch:0x47c3,sites:[0x44e2,0x4297,0x4662]}]
]);

export const sequenceProfile=digest=>revisions.get(digest)?.profile;
export function observeSequence(bytes,track,digest){
  const revision=revisions.get(digest);
  if(!revision)return {next:createGbsDriver(bytes,track),sequence:()=>null};
  const {profile,title,table,fetch,sites}=revision;
  const {load,count}=readGbsHeader(bytes);
  const at=a=>112+a-load;
  const history=new Uint16Array(32),events=[],first=[];
  const observe=revision.channels&&legendObserver(profile);
  let cursor=0,call=0;
  const run=createGbsDriver(bytes,track,{onRomRead(address){
    let channel=0;
    if(observe)channel=observe(history,cursor,address);
    else if(history[(cursor-1)&31]===fetch){
      const from=history[(cursor-10)&31];
      channel=history[(cursor-8)&31]===sites[1]?2:from===sites[0]?1:from===sites[2]?3:0;
    }
    if(channel&&events.length<50000){
      first[channel]??=address;
      events.push({call,address,channel});
    }
    history[cursor++&31]=address;
  }});
  return {
    next(){const out=run();call++;return out;},
    sequence(){
      if(observe){
        const {channels}=revision;
        for(let i=0;i<count;i++){
          if(channels.every((ch,j)=>{
            const p=at(table)+2*(i*channels.length+j);
            return first[ch]===(bytes[p]|bytes[p+1]<<8);
          }))return {title,profile,slot:i+1,events,listingOnly:true,channels:channels.length};
        }
        return null;
      }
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
  if(legendReaders[profile])return legendInstruction(bytes.subarray(start),profile,channel);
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
