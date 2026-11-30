import {pulseSweepMuted,createNesFrameCounters,writeNesFrameCounter,advanceNesFrameCounters} from './nes_frame_counters.js';
import {FdsAudio} from '../js/fds_audio.js';
import {Ym2612VGM} from '../js/ym2612vgm.js?v=pokey-vgm-1';
export function createNesMonitor(fds=false,clock=1789773){return {lengths:createNesFrameCounters(clock),fds:fds?new FdsAudio():null,fdsTrigger:0,fdsGate:false,enabled:0,registers:new Uint8Array(32),channels:Array.from({length:3},()=>({freq:0,trigger:0,keyOn:false}))};}
export function applyNesWrite(state,register,value){
  if(register>31){
    if(!state.fds)return false;
    state.fds.write(register,value);
    const gate=fdsGate(state.fds);
    if(gate&&!state.fdsGate)state.fdsTrigger++;
    state.fdsGate=gate;return true;
  }
  writeNesFrameCounter(state.lengths,register,value,(ch,offset,open)=>{state.channels[ch].keyOn=open;});
  state.registers[register]=value;
  if(register===0x15)state.enabled=value;
  state.channels.forEach((ch,i)=>{
    const base=i*4;
    ch.freq=i<2?state.lengths.sweeps[i].progTimerMax:state.registers[base+2]|((state.registers[base+3]&7)<<8);
    if(register===base+3 && (state.enabled&(1<<i))){ch.keyOn=true;ch.trigger++;}
    if(!(state.enabled&(1<<i)))ch.keyOn=false;
  });
  const tri=state.lengths.triangle;
  state.channels[2].keyOn=tri.length>0 && tri.linear>0;
  return true;
}
export function advanceNesNotes(state,frames,onChange){
  advanceNesFrameCounters(state.lengths,frames,(ch,offset,open=false)=>{
    if(ch<2)state.channels[ch].freq=state.lengths.sweeps[ch].progTimerMax;
    state.channels[ch].keyOn=open;
    onChange(ch,offset);
  });
}
export function describeNesNotes(state,clock=1789773){
  const notes=state.channels.map((ch,i)=>{
    const control=state.registers[i*4];
    const audible=ch.keyOn && (i===2 ? ch.freq>1 : !pulseSweepMuted(state.lengths.sweeps[i]) && (!(control&16)||(control&15)>0));
    return {name:`NES CH${i+1}`,type:i===2?'Triangle':'Pulse',freq:ch.freq,trigger:ch.trigger,keyOn:audible,midi:audible?69+12*Math.log2(clock/((i===2?32:16)*(ch.freq+1))/440):null};
  });
  if(state.fds){
    const f=state.fds,hz=clock*f.freq/4194304,keyOn=fdsGate(f);
    notes.push({name:'FDS',type:'Wavetable (base pitch)',freq:hz,trigger:state.fdsTrigger,keyOn,
      midi:keyOn?69+12*Math.log2(hz/440):null});
  }
  return notes;
}
function fdsGate(f){return f.io&&!f.halt&&!f.writeEnabled&&f.freq>0&&(f.env[0].gain>0||(!f.env[0].disabled&&f.env[0].up));}
export function extractNesNotes(source){
  const warnings=new Map(),warn=text=>warnings.set(text,{count:(warnings.get(text)?.count??0)+1});
  const parser=new Ym2612VGM(source,{logger:{warn}}),state=createNesMonitor(!!(parser.header.nesApuClock & 0x80000000),parser.header.nesApuClock&0x3fffffff);
  if(parser.header.nesApuClock & 0x40000000)throw new Error('NES dual chips are not supported');
  const channels=Array.from({length:state.fds?4:3},(_,i)=>({name:i===3?'FDS':`NES CH${i+1}`,notes:[],active:null}));let time=0;
  const close=(ch,end=time)=>{if(ch.active)ch.notes.push({...ch.active,end});ch.active=null;};
  function update(at=time){
    describeNesNotes(state,parser.header.nesApuClock & 0x3fffffff).forEach((n,i)=>{
      const ch=channels[i];if(ch.active&&n.keyOn&&ch.active.midi===n.midi&&ch.active.key===n.trigger)return;
      close(ch,at);if(n.keyOn)ch.active={start:at,midi:n.midi,key:n.trigger};
    });
  }
  const targets={nesApu:{writeRegister:(r,v)=>{
    if(r>31&&!state.fds)throw new Error('FDS registers require the FDS header flag');
    applyNesWrite(state,r,v);
    update();
  }}};
  if(state.fds)warn('FDS base frequency only; modulation, waveform harmonics and timed envelope/release are not transcribed. Envelope-controlled gates are approximate.');
  warn('NES noise/DMC omitted from pitched notes; pulse lengths and triangle length/linear gates are tracked. Pulse pitch follows the sweep divider; volume envelopes are approximate.');
  while(true){const event=parser.playStep(targets);if(event.type==='wait')parser.consumeWait(targets,event.samples,n=>{advanceNesNotes(state,n,(_ch,offset)=>update(time+offset));time+=n;});else if(event.type==='end')break;}
  channels.forEach(ch=>close(ch));return {channels,warnings,time,parserHeader:parser.header};
}
