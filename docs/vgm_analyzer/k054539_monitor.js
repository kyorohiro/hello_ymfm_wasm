// SPDX-License-Identifier: BSD-3-Clause
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';
import {createK054539Playback} from './k054539_playback.js';
import {mountPcmVoicePanel} from './k053260_monitor.js';
import {drawWave} from '../synth-cps1/sample-view.js';

export function createK054539Cursor(buffer,index) {
  let core,frame,time,revision=0,flags;
  const starts=new Array(8),startGenerations=new Uint32Array(8);
  let generation=0;
  function advance(t) {
    const end=Math.floor(t*core.sampleRate()/44100);
    if(end>frame) core.inspection.advance(end-frame);
    frame=end;
  }
  const cursor=createPcmMonitorCursor(buffer,header=>{
    flags=header.k054539Flags;
    core=createK054539Playback(header.k054539Clock&0x3fffffff,flags);
    frame=0;generation=0;startGenerations.fill(0);starts.fill(null);revision++;
  },(event,t)=>{
    if(event.chipIndex!==index) return;
    if(event.type==='k054539-write') {
      advance(t);
      core.k054539Target.writeRegister(event.register,event.value);
      if(event.register===0x214 && !(core.inspection.regs[0x22f]&128)) {
        for(let ch=0;ch<8;ch++) if(event.value&(1<<ch)) {starts[ch]=core.inspection.read24(ch*32+12);startGenerations[ch]=generation;}
      }
    } else if(event.type==='k054539-rom-data') {
      advance(t);core.k054539Target.loadSampleMemory(event.data,event.offset,event.memorySize);revision++;generation++;
    }
  },advance);
  time=0;
  return {
    seek(target,looping) {
      if(target<time) {cursor.seek(0,looping);time=0;}
      const deadline=performance.now()+8;
      do {
        const next=Math.min(target,time+4410);
        if(!cursor.seek(next,looping)) return false;
        time=next;
      } while(time<target && performance.now()<deadline);
      return time===target;
    },
    starts,startGenerations,get state(){return core.inspection;},get rate(){return core.sampleRate();},
    get flags(){return flags;},get revision(){return revision;}
  };
}

export function mountK054539Monitor(root,buffer,index,mountList,mutes) {
  const cursor=createK054539Cursor(buffer,index);
  const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(6,'0');
  const labels=['Source','Key-on ROM start','Current position','Playback rate','Direction / loop','Loop address',
    'Dry attenuation / pan code','Reverb send attenuation','Reverb delay (register ticks)','Waveform'];
  const monitor=mountPcmVoicePanel(root,'K054539',8,cursor,labels,i=>Boolean(cursor.state.regs[0x22c]&(1<<i)),(ch,canvas,view)=>{
    const {regs,read24,preview}=cursor.state, base=ch*32,mode=regs[0x200+2*ch],start=cursor.starts[ch];
    const format=mode&12,delay=(regs[base+6]|regs[base+7]<<8)>>3;
    const rows=[['8-bit PCM','16-bit PCM','4-bit DPCM','Reserved'][format>>2],start===null?'—':hex(start),
      hex(read24(base+12)),(read24(base)*cursor.rate/65536).toFixed(1)+' Hz',
      (mode&32?'Reverse':'Forward')+' / '+(regs[0x201+2*ch]&1?'On':'Off'),hex(read24(base+8)),
      regs[base+3]+' / 0x'+regs[base+5].toString(16).toUpperCase(),regs[base+4]+(cursor.flags&2?' (return disabled)':''),delay];
    const key=[cursor.revision,start,mode].join('/');
    if(key!==view.waveKey) {
      view.waveKey=key;
      const samples=start===null?[]:preview(start,mode);
      view.count=samples.length;
      const width=Math.min(canvas.width,samples.length);
      const min=new Float32Array(width).fill(1),max=new Float32Array(width).fill(-1);
      samples.forEach((value,i)=>{
        const col=Math.floor(i*width/samples.length);
        min[col]=Math.min(min[col],value/32768); max[col]=Math.max(max[col],value/32768);
      });
      drawWave(canvas,min,max);
    }
    canvas.hidden=!view.count;
    return [...rows,view.count?'First '+view.count+' samples from key-on':'—'];
  }, ['Source','Current position','Dry attenuation / pan code','Reverb send attenuation'],ready=>list?.update(ready?cursor:null,mutes));
  const list=mountList?.(root,buffer,index);
  return {...monitor,dispose:list?.dispose};
}
