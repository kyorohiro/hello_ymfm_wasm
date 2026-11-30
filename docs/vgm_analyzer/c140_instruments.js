// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {createC140State,c140SampleRate} from './c140_playback.js';
import {createC219State,c219SampleRate} from './c219_playback.js';
import {mountSampleInstruments} from './sample_instruments.js';
import {encodeMonoSampleWav} from './vgm_wav.js';
import {SongSampleMemory} from '../synth-cps1/song-samples.js';
import {drawWave} from '../synth-cps1/sample-view.js';

export function scanC140Instruments(buffer,index=0) {
  const items=[], current=new Set(), versions=new Map(), memory=new SongSampleMemory();
  let state,rate,capacity,mask,c219,stored=0;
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
      memory.observe(event.offset,c219 ? length-length%2 : length,size);
      mask=size ? 2**Math.ceil(Math.log2(size))-1 : 0;
      current.clear();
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
    const length=end-start, key=[address,length,codec].join('/');
    if(current.has(key))return;
    current.add(key);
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
      pcm=Int16Array.from({length},(_,i)=>state.sampleAt(address+i,codec));
    }
    // A later ROM update may replace this range, or only touch another bank.
    const previous=versions.get(key)??[];
    if(previous.some(old=>pcm ? old && pcm.every((v,i)=>v===old[i]) : !old))return;
    previous.push(pcm);
    versions.set(key,previous);
    stored+=pcm?.byteLength??0;
    if(stored>64*1024*1024 || items.length>=16384)throw Error('PCM instrument scan exceeded the sample storage limit.');
    items.push({chip:c219 ? 'C219' : 'C140',bank,address,start,end,codec,channel,time,pcm,rate});
  });
  return {items,step:()=>cursor.seek(Infinity,false,4096)};
}

export function c140SampleWav(item){
  return item.pcm && encodeMonoSampleWav(item.pcm.length,item.rate,i=>item.pcm[i]/32768);
}

const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(4,'0');
export function mountC140Instruments(root,jump,index){
  return mountSampleInstruments(root,jump,{
    name:'PCM',scan:bytes=>scanC140Instruments(bytes,index),downloads:[],
    label:h=>'Bank '+hex(h.bank)+' · '+hex(h.start)+'–'+hex(h.end)+' · '+(h.codec ? (h.chip==='C219' ? 'μ-law' : 'Compressed') : 'Linear'),
    notice:h=>'First use CH'+(h.channel+1)+' · '+(h.end-h.start)+' samples · End exclusive · '+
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
