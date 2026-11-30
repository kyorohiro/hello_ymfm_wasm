// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {createC140State,c140SampleRate} from './c140_playback.js';
import {createC352Playback} from './c352_playback.js';
import {createC219State,c219SampleRate} from './c219_playback.js';
import {mountSampleInstruments} from './sample_instruments.js';
import {encodeMonoSampleWav} from './vgm_wav.js';
import {SongSampleMemory} from '../synth-cps1/song-samples.js';
import {drawWave} from '../synth-cps1/sample-view.js';

function sampleCollection(){
  const items=[], current=new Map(), versions=new Map(), memory=new SongSampleMemory();
  let mask=0, stored=0;
  function observe(offset,length,size){
    memory.observe(offset,length,size);
    mask=size ? 2**Math.ceil(Math.log2(size))-1 : 0;
    current.clear();
  }
  function record(hit,sampleAt){
    const {address,length,codec}=hit, key=[address,length,codec].join('/');
    if(current.has(key))return current.get(key);
    // Resolve ROM mirroring exactly as sampleAt does, but distinguish holes in
    // a partial data block from an explicitly supplied 0xff sample.
    let pcm=null, covered=0;
    while(memory.size && covered<length){
      const offset=(address+covered)&mask;
      const range=memory.ranges.find(([a,b])=>a<=offset && offset<b);
      if(!range)break;
      covered+=Math.min(range[1]-offset,length-covered);
    }
    if(covered===length){
      pcm=Int16Array.from({length},(_,i)=>sampleAt(address+i,codec));
    }
    // A later ROM update may replace this range, or only touch another bank.
    const previous=versions.get(key)??[];
    let item=previous.find(old=>pcm ? old.pcm && pcm.every((v,i)=>v===old.pcm[i]) : !old.pcm);
    if(!item){
      stored+=pcm?.byteLength??0;
      if(stored>64*1024*1024 || items.length>=16384)throw Error('PCM instrument scan exceeded the sample storage limit.');
      item={...hit,pcm};
      items.push(item);previous.push(item);versions.set(key,previous);
    }
    current.set(key,item);
    return item;
  }
  return {items,observe,record};
}

export function scanC140Instruments(buffer,index=0) {
  const collection=sampleCollection();
  let state,rate,capacity,c219;
  const cursor=createPcmMonitorCursor(buffer,header=>{
    c219=header.c140Banking===2;
    state=c219 ? createC219State() : createC140State(header.c140Banking);
    rate=Math.round((c219 ? c219SampleRate : c140SampleRate)(header.c140Clock & 0x3fffffff));
    capacity=c219 ? 0x2000000 : header.c140Banking===1 ? 0x200000 : 0x100000;
  },(event,time)=>{
    if(event.chipIndex!==index)return;
    if(event.type==='c140-rom-data'){
      state.loadSampleMemory(event.data,event.offset,event.memorySize);
      const size=Math.min(capacity,event.memorySize);
      const length=Math.max(0,Math.min(size-event.offset,event.data.length));
      // The C219 loader consumes complete byte pairs from each VGM block.
      collection.observe(event.offset,c219 ? length-length%2 : length,size);
      return;
    }
    if(event.type!=='c140-write')return;
    const reg=event.register & 511;
    state.writeRegister(reg,event.value);
    if(reg>=state.voices.length*16 || (c219 && (event.value&4)) || (reg&15)!==5 || !(event.value&128))return;
    const channel=reg>>4, {start,end}=state.voices[channel];
    if(end<=start)return;
    const bank=c219 ? state.bankFor(channel) : state.regs[reg-1];
    const address=state.baseAddress(bank,start), codec=event.value & (c219 ? 1 : 8);
    collection.record({chip:c219 ? 'C219' : 'C140',bank,address,start,end,codec,channel,time,rate,length:end-start},state.sampleAt);
  });
  return {items:collection.items,step:()=>cursor.seek(Infinity,false,4096)};
}

export function scanC352Instruments(buffer,index=0){
  const collection=sampleCollection();
  let core,rate;
  const cursor=createPcmMonitorCursor(buffer,header=>{
    core=createC352Playback(header.c352Clock,header.c352Divider);
    rate=Math.round(core.sampleRate());
  },(event,time)=>{
    if(event.chipIndex!==index)return;
    if(event.type==='c352-rom-data'){
      core.c352Target.loadSampleMemory(event.data,event.offset,event.memorySize);
      const size=Math.min(event.memorySize,0x1000000);
      collection.observe(event.offset,Math.max(0,Math.min(event.data.length,size-event.offset)),size);
    }else if(event.type==='c352-write'){
      // 0x202 commits all pending keys together. A simultaneous key-off wins.
      if(event.register===0x202)core.inspection.voices.forEach(({regs},channel)=>{
        const flags=regs[3];
        if(!(flags&0x4000) || (flags&0x2010))return;
        const bank=regs[4]&255,start=regs[5],end=regs[6],codec=flags&8;
        const mode=flags&3,reverse=mode===1;
        const length=((reverse ? start-end : end-start)&65535)+1;
        const first=(bank<<16)|start;
        const address=(reverse ? first-length+1 : first)&0xffffff;
        const item=collection.record({chip:'C352',bank,start,end,address,length,codec,channel,time,rate},core.inspection.sampleAt);
        const direction=['Forward','Reverse','Forward loop','Ping-pong'][mode]+(mode===2 && flags&32 ? ' · Linked' : '');
        (item.directions??=new Set()).add(direction);
      });
      core.c352Target.writeRegister(event.register,event.value);
    }
  });
  return {items:collection.items,step:()=>cursor.seek(Infinity,false,4096)};
}

export function c140SampleWav(item){
  return item.pcm && encodeMonoSampleWav(item.pcm.length,item.rate,i=>item.pcm[i]/32768);
}

const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(4,'0');
export function mountNamcoPcmInstruments(root,jump,index,scan=scanC140Instruments){
  return mountSampleInstruments(root,jump,{
    name:'PCM',scan:bytes=>scan(bytes,index),downloads:[],
    label:h=>'Bank '+hex(h.bank)+' · '+hex(h.start)+'–'+hex(h.end)+' · '+(h.codec ? (h.chip==='C140' ? 'Compressed' : 'μ-law') : 'Linear'),
    notice:h=>'First use CH'+(h.channel+1)+' · '+h.length+' samples · '+
      (h.directions ? 'End inclusive · '+[...h.directions].join(' / ')+' · ROM '+hex(h.address)+'–'+hex((h.address+h.length-1)&0xffffff)+' · ' : 'End exclusive · ')+
      (h.pcm?'1× playback at '+h.rate+' Hz':'Incomplete ROM data'),
    draw(canvas,item){
      canvas.hidden=!item?.pcm;
      if(!item?.pcm)return;
      const width=Math.min(canvas.width,item.pcm.length);
      const min=new Float32Array(width).fill(1),max=new Float32Array(width).fill(-1);
      item.pcm.forEach((sample,i)=>{
        const bin=Math.floor(i*width/item.pcm.length),v=sample/32768;
        min[bin]=Math.min(min[bin],v);max[bin]=Math.max(max[bin],v);
      });
      drawWave(canvas,min,max);
    },
    canPreview:h=>Boolean(h.pcm),audition:c140SampleWav,wav:c140SampleWav,
    wavName:(h,i)=>h.chip.toLowerCase()+'-'+(index+1)+'-sample'+(i+1)+'-'+hex(h.address)+'.wav',
  });
}
