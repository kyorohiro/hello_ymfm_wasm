import {Ym2612VGM} from '../js/ym2612vgm.js?v=pokey-vgm-1';

export function createWonderSwanMonitor(clock=3072000) {
  return {control:0, output:0, tickRate:Math.floor(clock/128), phase:0, sweepTicks:0, interval:64, step:0, channels:Array.from({length:4},()=>({freq:0,volume:0,trigger:0}))};
}

// The core ticks at integer clock/128. Sweeping pauses with the gate or
// headphone output off, but the underlying tick phase continues to advance.
export function advanceWonderSwanSweep(state,frames,onPitch){
  const phase=state.phase,units=phase+frames*state.tickRate;
  const ticks=Math.floor(units/44100);
  state.phase=units%44100;
  if(!ticks || (state.control&0x44)!==0x44 || !(state.output&8))return;
  const previous=state.sweepTicks,total=previous+ticks;
  const steps=Math.floor(total/state.interval);
  state.sweepTicks=total%state.interval;
  const channel=state.channels[2];
  if(!steps || !state.step)return;
  if(!onPitch || !channel.volume){
    channel.freq=(channel.freq+steps*state.step)&2047;
    return;
  }
  // Shortening the interval can make several steps due on the first tick.
  let tick=Math.max(1,state.interval-previous),due=Math.floor((previous+tick)/state.interval);
  while(tick<=ticks){
    channel.freq=(channel.freq+due*state.step)&2047;
    onPitch(2,Math.ceil((tick*44100-phase)/state.tickRate));
    tick+=state.interval-(previous+tick)%state.interval;
    due=1;
  }
}

export function applyWonderSwanWrite(state, register, value) {
  if (register >= 0 && register <= 0x1f) register += 0x80;
  value &= 255;
  if (register >= 0x80 && register <= 0x87) {
    const ch=state.channels[(register-0x80)>>1];
    ch.freq=register&1 ? (ch.freq&255)|((value&7)<<8) : (ch.freq&0x700)|value;
    return true;
  }
  if (register >= 0x88 && register <= 0x8b) {
    state.channels[register-0x88].volume=value;
    return true;
  }
  if (register === 0x8c) {state.step=(value<<24)>>24;return true;}
  if (register === 0x8d) {state.interval=64*((value&31)+1);return true;}
  if (register === 0x90) {
    state.channels.forEach((ch,i)=>{if (!(state.control&(1<<i)) && (value&(1<<i))) ch.trigger++;});
    state.control=value;
    return true;
  }
  if (register === 0x91) {state.output=value&15;return true;}
  return false;
}

export function describeWonderSwanNotes(state, clock) {
  return state.channels.map((ch,index)=>{
    const type=index===1&&(state.control&0x20)?'Voice PCM'
      :index===2&&(state.control&0x40)?'Sweep'
      :index===3&&(state.control&0x80)?'Noise':'Wave';
    const enabled=Boolean(state.control&(1<<index));
    const audible=enabled && Boolean(state.output&8) && ch.volume!==0;
    const keyOn=audible && (type==='Wave'||type==='Sweep') && clock>0;
    const hz=clock/(32*(2048-ch.freq));
    const reason=!enabled?'Off':!(state.output&8)?'Output off':!ch.volume?'Silent':!keyOn?type:null;
    return {name:`WonderSwan CH${index+1}`,type,reason,enabled,audible,keyOn,
      midi:keyOn?69+12*Math.log2(hz/440):null,freq:ch.freq,trigger:ch.trigger};
  });
}

export function extractWonderSwanNotes(source) {
  const warnings=new Map();
  const warn=text=>warnings.set(text,{count:(warnings.get(text)?.count??0)+1});
  const parser=new Ym2612VGM(source,{logger:{warn}});
  if (!parser.header.wonderswanClock || (parser.header.wonderswanClock&0xc0000000)) {
    throw new Error('WonderSwan Note-ish requires a single WonderSwan');
  }
  const state=createWonderSwanMonitor(parser.header.wonderswanClock);
  const channels=Array.from({length:4},(_,i)=>({name:`WonderSwan CH${i+1}`,notes:[],active:null}));
  let time=0;
  const close=ch=>{if(ch.active&&time>ch.active.start)ch.notes.push({...ch.active,end:time});ch.active=null;};
  const update=()=>{
    describeWonderSwanNotes(state,parser.header.wonderswanClock).forEach((note,i)=>{
      const ch=channels[i];
      if(ch.active&&note.keyOn&&ch.active.midi===note.midi&&ch.active.key===note.trigger)return;
      close(ch);
      if(note.keyOn)ch.active={start:time,midi:note.midi,key:note.trigger};
    });
  };
  const targets={wonderswan:{writeRegister(r,v){if(applyWonderSwanWrite(state,r,v))update();},writeMemory(){}}};
  warn('WonderSwan wavetable base pitches only; CH3 sweep steps follow the playback clock. CH2 voice PCM and CH4 noise intervals are omitted. Waveform harmonics and RAM rewriting are not inferred.');
  while(true){
    const event=parser.playStep(targets);
    if(event.type==='wait')parser.consumeWait(targets,event.samples,n=>{
      const start=time;
      advanceWonderSwanSweep(state,n,(_ch,offset)=>{time=start+offset;update();});
      time=start+n;
    });
    else if(event.type==='end')break;
  }
  channels.forEach(close);
  return {channels,warnings,time,parserHeader:parser.header};
}
