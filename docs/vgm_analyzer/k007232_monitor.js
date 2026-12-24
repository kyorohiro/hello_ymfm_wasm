// SPDX-License-Identifier: BSD-3-Clause
import {createK007232Playback} from './k007232_playback.js';
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {mountPcmVoicePanel} from './k053260_monitor.js';
import {mountSampleInstruments} from './sample_instruments.js';
import {drawInstrumentWave,instrumentWav} from './pcm_instrument_samples.js';
import {SongSampleMemory} from '../synth-cps1/song-samples.js';

const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(5,'0');
export function createK007232Cursor(buffer,index=0,onTrigger){
  let core,frame,revision=0,memory;
  function advance(time){
    if(onTrigger)return;
    const until=Math.floor(time*core.sampleRate()/44100);
    core.inspection.advance(until-frame);
    frame=until;
  }
  const cursor=createPcmMonitorCursor(buffer,header=>{
    core=createK007232Playback(header.k007232Clock&0x3fffffff);
    frame=0;
    memory=new SongSampleMemory();
    revision++;
  },(event,time)=>{
    if(event.chipIndex!==index || !event.type.startsWith('k007232-'))return;
    advance(time);
    if(event.type==='k007232-rom-data'){
      core.k007232Target.loadSampleMemory(event.data,event.offset,event.memorySize);
      memory.observe(event.offset,event.data.length,event.memorySize);
      revision++;
    }else{
      core.k007232Target.writeRegister(event.register,event.value);
      const reg=event.register===31?event.value:event.register;
      if(onTrigger && (reg===5||reg===11))onTrigger(reg===5?0:1,time);
    }
  },advance);
  // A gap in a partial dump is not proof of a sample terminator.
  function sample(start){
    const range=memory.ranges.find(([a,b])=>a<=start && start<b);
    if(!range)return null;
    const bytes=core.inspection.rom.subarray(start,Math.min(range[1],(start&~0x1ffff)+0x20000));
    const length=bytes.findIndex(b=>b&128);
    return length<0?null:Int16Array.from(bytes.subarray(0,length),b=>(b-64)*512);
  }
  return {seek:cursor.seek,sample,get state(){return core.inspection;},get revision(){return revision;}};
}

export function scanK007232Instruments(buffer,index=0){
  const items=[],seen=new Set();
  let stored=0;
  const cursor=createK007232Cursor(buffer,index,(channel,time)=>{
    const v=cursor.state.settings(channel);
    const key=cursor.revision+'/'+v.start;
    if(seen.has(key))return;
    seen.add(key);
    const pcm=cursor.sample(v.start);
    if(pcm?.length===0)return;
    stored+=pcm?.byteLength??0;
    if(stored>64*1024*1024 || items.length>=16384)throw Error('K007232 sample storage limit exceeded.');
    items.push({...v,channel,time,pcm,rate:Math.round(v.rate)});
  });
  return {items,step:()=>cursor.seek(Infinity,false,4096)};
}

export function mountK007232Instruments(root,jump,index){
  return mountSampleInstruments(root,jump,{
    name:'K007232',scan:bytes=>scanK007232Instruments(bytes,index),downloads:[],
    label:v=>'PCM7 · '+hex(v.start)+' · CH'+(v.channel+1),
    notice:v=>'First use '+(v.time/44100).toFixed(3)+' s · '+(v.pcm?
      v.pcm.length+' frames · '+v.rate+' Hz':'Incomplete ROM or missing terminator'),
    draw:drawInstrumentWave,canPreview:v=>Boolean(v.pcm && v.rate),wav:instrumentWav,audition:instrumentWav,
    wavName:v=>'k007232-'+(index+1)+'-'+hex(v.start)+'.wav',
  });
}

export function mountK007232Monitor(root,buffer,index){
  const cursor=createK007232Cursor(buffer,index);
  return mountPcmVoicePanel(root,'K007232',2,cursor,
    ['Start','Bank / loop','Rate','Volume L / R','Position','Frames'],ch=>cursor.state.active(ch),
    (ch,canvas,view)=>{
      const v=cursor.state.settings(ch);
      if(!v.triggered){canvas.hidden=true;return Array(6).fill('—');}
      const key=cursor.revision+'/'+v.start;
      if(key!==view.waveKey){
        const pcm=cursor.sample(v.start);
        view.length=pcm?.length;
        view.waveKey=key;
        if(view.length){
          const wave=view.wave??=document.createElement('canvas');
          wave.width=canvas.width;wave.height=canvas.height;
          drawInstrumentWave(wave,{pcm});
        }
      }
      canvas.hidden=!view.length;
      if(view.length){
        const ctx=canvas.getContext('2d');
        ctx.drawImage(view.wave,0,0);
        if(v.playing){
          ctx.fillStyle='#7cecff';
          ctx.fillRect(Math.floor((v.position-v.start)*canvas.width/view.length),0,2,canvas.height);
        }
      }
      return [hex(v.start),v.bank+' / '+(v.loop?'On':'Off'),v.code+' · '+v.rate.toFixed(1)+' Hz',
        v.left+' / '+v.right,hex(v.position),view.length??'Incomplete ROM'];
    },['Start','Rate','Volume L / R','Position']);
}
