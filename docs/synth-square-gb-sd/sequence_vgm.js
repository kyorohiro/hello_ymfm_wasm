// SPDX-License-Identifier: BSD-3-Clause
import {compilePulseFlow} from './flow.js';
import {frame} from './flow_player.js';

export function prepareSequence(tracks,settings,reads){
  // Collect real lookup results, including jump destinations and same-value reads.
  if(reads)settings={...settings,onRead(call,channel,kind,address,attack=false){
    const bank=settings[kind],index=address-bank.address;
    const raw=bank.bytes[index+1];
    reads.push({call,channel,kind,address,attack,duration:bank.bytes[index],
      value:kind==='vibrato'&&raw>=128?raw-256:raw});
  }};
  const channel=n=>tracks.find(t=>t.channel===n);
  const one=channel(1);
  const calls=compilePulseFlow(channel(2),settings,one,channel(3));
  if(calls.length<=2)throw Error('Sequence has no playback interval.');
  // Audition setup precedes PLAY 1 at sample zero.
  calls[0]=[[22,128],[20,119],[21,34],[21,255]];
  if(one)calls[0].push([1,128]);
  calls[0].push([6,128]);
  return calls;
}

export function renderSequence(calls,write,wait){
  for(const [i,writes] of calls.entries()){
    for(const [reg,value] of writes)write(reg,value);
    if(i>0&&i<calls.length-1){
      const offset=frame(i-1);
      wait(frame(i)-offset,offset);
    }
  }
}

// VGM 1.61, one DMG. Keep the last PLAY's writes before the end marker.
export function sequenceVgm(calls){
  const start=0x100;
  const commands=[];
  renderSequence(calls,(reg,value)=>{
    if(!Number.isInteger(reg)||reg<0||reg>47||!Number.isInteger(value)||value<0||value>255)
      throw Error('Invalid DMG register write.');
    commands.push(0xb3,reg,value);
  },samples=>commands.push(0x61,samples&255,samples>>8));
  const bytes=new Uint8Array(start+commands.length+1);
  const view=new DataView(bytes.buffer);
  bytes.set([0x56,0x67,0x6d,0x20]);
  view.setUint32(4,bytes.length-4,true);
  view.setUint32(8,0x161,true);
  view.setUint32(0x18,frame(calls.length-2),true);
  view.setUint32(0x34,start-0x34,true);
  view.setUint32(0x80,4194304,true);
  bytes.set(commands,start);
  bytes[bytes.length-1]=0x66;
  return bytes;
}
