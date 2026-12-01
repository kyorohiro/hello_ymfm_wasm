// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {createYmz280bPlayback,createYmz280bSampleReader} from './ymz280b_playback.js';
import {SongSampleMemory} from '../synth-cps1/song-samples.js';
import {drawWave} from '../synth-cps1/sample-view.js';
import {mountSampleInstruments,mountUsedPcmList} from './sample_instruments.js';
import {drawInstrumentWave,instrumentWav} from './pcm_instrument_samples.js';

const formats=['','ADPCM4','PCM8','PCM16'];
const hex=value=>'0x'+value.toString(16).toUpperCase().padStart(6,'0');

export function scanYmz280bInstruments(buffer,index=0) {
  const items=[],versions=new Map(),current=new Set(),coverage=new SongSampleMemory();
  let core,clock,stored=0;
  function capture(channel,time) {
    const voice=core.inspection.voices[channel];
    const [start,loopStart,loopEnd,end]=voice.addresses.map(n=>n>>>1);
    if (!voice.mode || end<=start) return;
    const key=[voice.mode,start,end].join('/');
    if (current.has(key)) return;
    current.add(key);
    const covered=coverage.ranges.some(([a,b])=>a<=start && b>=end);
    const bytes=covered ? core.inspection.rom.subarray(start,end) : null;
    const previous=versions.get(key) ?? [];
    if (previous.some(item=>bytes ? item.bytes && bytes.every((v,i)=>v===item.bytes[i]) : !item.bytes)) return;
    stored+=bytes?.length ?? 0;
    if (stored>64*1024*1024 || items.length>=16384) throw Error('YMZ280B instrument scan exceeded the sample storage limit.');
    const step=1+(voice.pitch & (voice.mode===1 ? 255 : 511));
    const item={start,end,mode:voice.mode,loop:voice.loop,loopStart,loopEnd,channel,time,
      rate:Math.max(1,Math.round(clock*step/(384*256))),bytes:bytes?.slice() ?? null};
    items.push(item);previous.push(item);versions.set(key,previous);
  }
  const cursor=createPcmMonitorCursor(buffer,header=>{
    clock=header.ymz280bClock & 0x3fffffff;
    core=createYmz280bPlayback(clock);
  },(event,time)=>{
    if(event.chipIndex!==index) return;
    if(event.type==='ymz280b-rom-data') {
      core.ymz280bTarget.loadSampleMemory(event.data,event.offset,event.memorySize);
      coverage.observe(event.offset,event.data.length,event.memorySize);
      current.clear();
    } else if(event.type==='ymz280b-write') {
      const {register,value}=event;
      const channel=(register>>2)&7;
      const voice=core.inspection.voices[channel];
      const wasKey=voice.key;
      const previouslyPlaying=register===0xff ? core.inspection.voices.map(v=>v.playing) : null;
      const written=core.ymz280bTarget.writeRegister(register,value);
      if(written!==undefined) {
        coverage.observe(written,1,core.inspection.rom.length);
        current.clear();
      }
      if (register<0x20 && (register&3)===1 && !wasKey && voice.playing) capture(channel,time);
      if (previouslyPlaying) core.inspection.voices.forEach((v,ch)=>{
        if(v.playing && !previouslyPlaying[ch]) capture(ch,time);
      });
    }
  });
  return {items,step:()=>cursor.seek(Infinity,false,2048)};
}

// Snapshot bytes are relative to Start. Ignore the loop and stop exactly at End.
function sampleReader(item) {
  if (!item?.bytes || (item.mode===3 && item.bytes.length%2)) return null;
  return createYmz280bSampleReader({mode:item.mode,addresses:[0,0,0,item.bytes.length*2]},item.bytes);
}

export function decodeYmz280bInstrument(item) {
  const reader=sampleReader(item);
  if(!reader)return null;
  return {...item,pcm:Int16Array.from({length:reader.count},()=>reader.read()*32768)};
}

export function mountYmz280bInstruments(root,jump,index) {
  let decoded;
  function selected(item) {
    if (decoded?.bytes!==item?.bytes || decoded?.mode!==item?.mode)
      decoded=decodeYmz280bInstrument(item);
    return decoded;
  }
  const panel=mountSampleInstruments(root,jump,{
    name:'YMZ280B',scan:bytes=>scanYmz280bInstruments(bytes,index),downloads:[],
    label:h=>formats[h.mode]+' · '+hex(h.start)+'–'+hex(h.end),
    notice:h=>'First use CH'+(h.channel+1)+' · '+(h.time/44100).toFixed(3)+' s · '+h.rate+' Hz · Loop '+
      (h.loop?hex(h.loopStart)+'–'+hex(h.loopEnd):'Off')+' · End exclusive'+
      (!h.bytes?' · Incomplete ROM data':h.mode===3 && h.bytes.length%2?' · Incomplete PCM16 word':''),
    draw(canvas,item){
      drawInstrumentWave(canvas,selected(item));
      if(canvas.hidden || !item.loop) return;
      const a=Math.max(item.start,item.loopStart),b=Math.min(item.end,item.loopEnd);
      if(a>=b) return;
      const scale=canvas.width/(item.end-item.start),ctx=canvas.getContext('2d');
      ctx.fillStyle='rgba(65,175,229,.38)';
      ctx.fillRect((a-item.start)*scale,0,Math.max(1,(b-a)*scale),canvas.height);
    },
    canPreview:h=>Boolean(selected(h)),audition:h=>instrumentWav(selected(h)),wav:h=>instrumentWav(selected(h)),
    wavName:(h,i)=>'ymz280b-'+(index+1)+'-'+(i+1)+'-'+formats[h.mode]+'-'+hex(h.start)+'.wav',
  });
  return {...panel,reset(){decoded=null;panel.reset();}};
}

export function mountYmz280bPcmList(root,buffer,index){
  return mountUsedPcmList(root,{
    name:'YMZ280B',className:'ymz280b-pcm-list',scan:()=>scanYmz280bInstruments(buffer,index),
    label:item=>formats[item.mode]+' · '+hex(item.start)+'–'+hex(item.end)+' · First use CH'+(item.channel+1),
    problem:item=>item.mode===3 && item.bytes?.length%2 ? 'Incomplete PCM16 word' : null,
    audition:item=>instrumentWav(decodeYmz280bInstrument(item)),
    *draw(canvas,item){
      const reader=sampleReader(item),width=Math.min(canvas.width,reader.count);
      const min=new Float32Array(width).fill(1),max=new Float32Array(width).fill(-1);
      for(let i=0;i<reader.count;i++){
        const col=Math.floor(i*width/reader.count),v=reader.read();
        min[col]=Math.min(min[col],v);max[col]=Math.max(max[col],v);
        if((i+1)%32768===0)yield;
      }
      drawWave(canvas,min,max);
    },
  });
}
