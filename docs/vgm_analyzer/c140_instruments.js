// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {createC140State,c140SampleRate} from './c140_playback.js';
import {createC352Playback} from './c352_playback.js';
import {createC219State,c219SampleRate} from './c219_playback.js';
import {mountSampleInstruments} from './sample_instruments.js';
import {sampleCollection,instrumentWav as c140SampleWav,drawInstrumentWave} from './pcm_instrument_samples.js';
export {c140SampleWav};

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

const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(4,'0');
export function mountNamcoPcmInstruments(root,jump,index,scan=scanC140Instruments){
  return mountSampleInstruments(root,jump,{
    name:'PCM',scan:bytes=>scan(bytes,index),downloads:[],
    label:h=>'Bank '+hex(h.bank)+' · '+hex(h.start)+'–'+hex(h.end)+' · '+(h.codec ? (h.chip==='C140' ? 'Compressed' : 'μ-law') : 'Linear'),
    notice:h=>'First use CH'+(h.channel+1)+' · '+h.length+' samples · '+
      (h.directions ? 'End inclusive · '+[...h.directions].join(' / ')+' · ROM '+hex(h.address)+'–'+hex((h.address+h.length-1)&0xffffff)+' · ' : 'End exclusive · ')+
      (h.pcm?'1× playback at '+h.rate+' Hz':'Incomplete ROM data'),
    draw:drawInstrumentWave,
    canPreview:h=>Boolean(h.pcm),audition:c140SampleWav,wav:c140SampleWav,
    wavName:(h,i)=>h.chip.toLowerCase()+'-'+(index+1)+'-sample'+(i+1)+'-'+hex(h.address)+'.wav',
  });
}
