// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {createGbsDriver,readGbsHeader} from '../vgm_analyzer/gbs/driver.js';

// Previous ROM bus addresses calibrated using the synthetic E4 probe.
// Only these exact program revisions have been checked.
const sites=new Map([
  ['a5d70a45b47108ff9f9617f8f09a1ff86557f3bf2c381cd16c218a236bc4eb38',[0x44a1,0x4813]],
  ['cb02d92726f46f42c01a2d86310a8912b10783f0309725f669479d643dc9b4ae',[0x448b,0x47f7]]
]);

// Check bus markers independently of the recordings, with both pulse
// channels and Wave selecting tables in the same PLAY.
export function checkE4Sites(start,digest){
  if(!sites.has(digest))return 'Uncalibrated GBS';
  const [select,length]=sites.get(digest);
  let prev;
  const reads=[];
  const other=[0xe4,0,82,255];
  const next=start([0xe7,128,0xe0,0,81,0xe4,0,82,0xd3,0,255],[255,130],[1,1,1,255,0,0,82],{
    pulse:other,wave:other,onRomRead(a){
      if([select,select+3,length,length+0x11f,length+0x121,length+0x127,length+8].includes(prev))reads.push(a);
      prev=a;
    }
  });
  for(let i=0;i<=9;i++)next();
  assert.deepEqual(reads,[0x5006,0x5007,0x5200,0x5201,0x5202,0x5203,0x5204,0x5205,0x5206,0x5200,0x5201]);
  return 'PASS';
}

export function observeE4({bytes,track},digest){
  if(!sites.has(digest))return null;
  const [select,length]=sites.get(digest);
  const {load}=readGbsHeader(bytes);
  const read=a=>bytes[112+a-load];
  let prev,lo,target,entry,jump,destination,tick=0,base;
  const rows=new Map();
  const next=createGbsDriver(bytes,track,{onRomRead(a){
    if(prev===select)lo=a;
    if(prev===select+3){
      if(a!==lo+1||read(lo-1)!==0xe4)throw Error('Unexpected E4 operand');
      target=read(lo)|(read(a)<<8);
    }
    // The jump handler is shared. Only follow the zero length read by CH2
    // in this PLAY, and require both pointer bytes before the destination.
    if(prev===length){entry=a;jump=null;destination=null;}
    if(prev===length+0x11f&&a===entry+1&&read(entry)===0)jump=entry;
    if(prev===length+0x121&&jump!=null){
      if(a!==jump+2)throw Error('Unexpected jump operand');
      destination=read(jump+1)|(read(a)<<8);
    }
    if(prev===length+0x127&&jump!=null){
      if(a!==destination)throw Error('Unexpected jump destination');
      entry=a;
    }
    if(prev===length+8){
      if(a!==entry+1||!read(entry)||rows.has(tick))throw Error('Unexpected pitch entry');
      const v=read(a);
      rows.set(tick,{target,entry,jump,duration:read(entry),offset:v<128?v:v-256});
      jump=null;entry=undefined;
    }
    prev=a;
  }});
  return {rows,read,next(){
    const events=next(),row=rows.get(tick++);
    for(const [i,e] of events.entries()){
      if(e.register!==9||events[i-1]?.register!==8)continue;
      const period=((e.value&7)<<8)|events[i-1].value;
      if(e.value&128)base=period;
      else if(row){row.base=base;row.period=period;}
    }
    return events;
  }};
}

export function verifyCycle({rows,read},points){
  const first=points[0].tick;
  const table=rows.get(first)?.target;
  if(!table)return 'noSelection';
  const reachable=new Set();
  for(let a=table;!reachable.has(a)&&reachable.size<256;){
    reachable.add(a);
    a=read(a)?a+2:read(a+1)|(read(a+2)<<8);
  }
  let prior,expected,branch;
  for(const {tick,period} of points){
    const row=rows.get(tick);
    if(!row)return 'noRead';
    if(row.target!==table||!reachable.has(row.entry))return 'pointer';
    if(expected!==undefined&&(row.entry!==expected||row.jump!==branch))return 'order';
    expected=row.entry+2;
    branch=read(expected)===0?expected:null;
    if(branch!==null)expected=read(expected+1)|(read(expected+2)<<8);
    const base=row.base;
    if(row.period!==period)return 'write';
    if(base==null||((base+row.offset)&2047)!==period)return 'value';
    if(prior&&tick!==prior)return 'timing';
    prior=tick+3*row.duration;
  }
  return 'verified';
}
