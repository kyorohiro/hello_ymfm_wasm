// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {createK053260Playback} from './k053260_playback.js';
import {sampleCollection,drawInstrumentWave,instrumentWav} from './pcm_instrument_samples.js';
import {encodeMonoSampleWav} from './vgm_wav.js';
import {mountSampleInstruments} from './sample_instruments.js';

const mask=0x1fffff;
const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(6,'0');

export function scanK053260Instruments(buffer,index=0){
  const collection=sampleCollection(mask);
  let core,clock,keys=0,decodedBytes=0;
  const cursor=createPcmMonitorCursor(buffer,header=>{
    clock=header.k053260Clock & 0x3fffffff;
    core=createK053260Playback(clock);
  },(event,time)=>{
    if(event.chipIndex!==index)return;
    const target=core.k053260Target;
    if(event.type==='k053260-rom-data'){
      target.loadSampleMemory(event.data,event.offset,event.memorySize);
      const size=Math.min(mask+1,event.memorySize);
      collection.observe(event.offset,Math.max(0,Math.min(event.data.length,size-event.offset)),size);
      return;
    }
    if(event.type!=='k053260-write')return;
    target.writeRegister(event.register,event.value);
    if((event.register&63)!==0x28)return;
    const rising=event.value & ~keys & 15;
    keys=event.value;
    for(let channel=0;channel<4;channel++){
      if(!(rising & (1<<channel)))continue;
      const {start,length,packed,direction,period}=core.inspection.settings(channel);
      if(!length)continue;
      // On the first pass the chip fetches offsets 1 through length inclusive.
      const address=(direction===1 ? start+1 : start-length)&mask;
      const item=collection.record({address,length,codec:packed,time},a=>core.inspection.decode(a,1,false,0,0)*256);
      const variants=item.variants??=new Map();
      if(variants.has(direction))continue;
      let pcm=null;
      if(item.pcm){
        const count=length*(packed?2:1);
        decodedBytes+=count*2;
        if(decodedBytes>64*1024*1024)throw Error('K053260 instrument scan exceeded the decoded sample limit.');
        let previous=0;
        pcm=Int16Array.from({length:count},(_,i)=>{
          previous=core.inspection.decode(start,direction,packed,i+(packed?2:1),previous);
          return previous*256;
        });
      }
      variants.set(direction,{start,address,length,packed,direction,channel,time,pcm,rate:Math.round(clock/period)});
    }
  });
  return {items:collection.items,step:()=>cursor.seek(Infinity,false,4096)};
}

// Browsers can reject WAV playback at the chip's lowest and highest rates.
// Keep downloads native; resample the audition to a standard playback rate.
function audition(h){
  if(!h.pcm || (h.rate>=8000 && h.rate<=96000))return instrumentWav(h);
  const hz=h.rate<8000?8000:48000;
  return encodeMonoSampleWav(Math.max(1,Math.round(h.pcm.length*hz/h.rate)),hz,
    i=>h.pcm[Math.min(h.pcm.length-1,Math.floor(i*h.rate/hz))]/32768);
}

export function mountK053260Instruments(root,jump,index){
  return mountSampleInstruments(root,jump,{
    name:'K053260',scan:bytes=>scanK053260Instruments(bytes,index),downloads:[],
    label:h=>(h.codec?'KADPCM':'PCM')+' · '+hex(h.address)+'–'+hex((h.address+h.length-1)&mask),
    variants:h=>[...h.variants.values()],
    notice:h=>'First use CH'+(h.channel+1)+' · '+(h.time/44100).toFixed(3)+' s · Start '+hex(h.start)+' · '+h.length+' bytes · '+(h.pcm?h.rate+' Hz':'Incomplete ROM data'),
    draw:drawInstrumentWave,canPreview:h=>Boolean(h.pcm),audition,wav:instrumentWav,
    wavName:h=>'k053260-'+(index+1)+'-'+hex(h.address)+'-'+(h.packed?'kadpcm':'pcm')+'-'+(h.direction===1?'forward':'reverse')+'.wav',
  });
}
