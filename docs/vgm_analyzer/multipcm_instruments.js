// SPDX-License-Identifier: BSD-3-Clause
import {createMultipcmCursor} from './multipcm_monitor.js';
import {drawInstrumentWave,instrumentWav} from './pcm_instrument_samples.js';
import {mountSampleInstruments} from './sample_instruments.js';
import {SongSampleMemory} from '../synth-cps1/song-samples.js';

export function scanMultipcmInstruments(buffer,index=0){
  const memory=new SongSampleMemory(), items=[], seen=new Set();
  let stored=0;
  const cursor=createMultipcmCursor(buffer,index,{
    rom({offset,data,memorySize}){
      memory.observe(offset,data.length,memorySize);
      seen.clear();
    },
    note(state,channel,time){
      const v=state.settings(channel);
      if(!v.length)return;
      const key=[v.id,v.start,v.length,v.bits].join('/');
      if(seen.has(key))return;
      seen.add(key);
      const end=v.start+(v.bits===12?Math.ceil(v.length*1.5):v.length);
      const covered=memory.ranges.some(([a,b])=>a<=v.start && end<=b);
      if(covered)stored+=v.length*2;
      if(stored>64*1024*1024 || items.length>=16384)throw Error('MultiPCM sample storage limit exceeded.');
      const pcm=covered?Int16Array.from({length:v.length},(_,i)=>state.decode(channel,i)):null;
      items.push({...v,channel,time,pcm,rate:Math.round(v.rate)});
    },
  });
  return {items,step:()=>cursor.seek(Infinity,false,4096)};
}
export function mountMultipcmInstruments(root,jump,index){
  return mountSampleInstruments(root,jump,{
    name:'MultiPCM',scan:bytes=>scanMultipcmInstruments(bytes,index),downloads:[],
    label:v=>'Sample '+v.id+' · '+v.bits+' bit · 0x'+v.start.toString(16).toUpperCase(),
    notice:v=>'First use CH'+(v.channel+1)+' · '+(v.time/44100).toFixed(3)+' s · '+v.length+' frames · Loop '+v.loop+' · '+(v.pcm?v.rate+' Hz':'Incomplete ROM data'),
    draw:drawInstrumentWave,canPreview:v=>Boolean(v.pcm && v.rate),wav:instrumentWav,audition:instrumentWav,
    wavName:v=>'multipcm-'+(index+1)+'-'+v.id+'-'+v.start.toString(16)+'.wav',
  });
}
