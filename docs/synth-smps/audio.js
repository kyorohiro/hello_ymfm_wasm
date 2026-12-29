// SPDX-License-Identifier: BSD-3-Clause
import {chipState} from './chip_state.js';
import {ymFactory,psgFactory} from './chip_modules.js';
import {createYm2612} from '../js/ym2612.js';
import {SegaPSG} from '../js/segapsg.js';
import {initDAC,triggerDAC,advanceDACIdle,renderDAC,dacClock} from './dac.js';
import {advance,startClock,queueEffect,startOneUp} from './clock.js';

export function renderFrame(clock,chip,psg,{fm=1,psg:level=1}={}) {
  advance(clock);
  const rate=chip.sampleRate();
  const stream=clock.dac ?? clock.tail;
  // A long fade IRQ can miss the next interrupt pulse while reloading voices.
  // Render the extra time without advancing music, SFX or the fade twice.
  const periods=clock.fadeFrames && stream?.active && stream.pauseCycles>dacClock/60 ? 2 : 1;
  const n=Math.round((clock.frame-1+periods)*rate/60)-Math.round((clock.frame-1)*rate/60);
  // In the tested VBlank path the bus stays requested through RTE on
  // music load and DAC END. Freeze the Z80, but keep the YM and PSG running.
  const held=clock.dacBusHeld;
  if(!held && stream && !stream.active && clock.song.profile==='sonic1') advanceDACIdle(stream,n,rate);
  const out=clock.render ? clock.render(chip,n,rate) : !held && stream?.active ? renderDAC(stream,chip,n,rate) : chip.generateStereoView(n);
  // Chip views expose capacity, including a stale tail on shorter frames.
  const tone=psg?.generateStereoView(n);
  if(tone || fm!==1) {
    for(let i=0;i<n;i++) {
      out.left[i]=out.left[i]*fm+(tone?tone.left[i]*level:0);
      out.right[i]=out.right[i]*fm+(tone?tone.right[i]*level:0);
    }
  }
  return {left:out.left.subarray(0,n),right:out.right.subarray(0,n),tone:tone?.left.subarray(0,n)};
}

// Direct drum audition uses the same YM2612 writes without music IRQ pauses.
export function startDrum(key,sample,write,offset=0) {
  if(!Number.isInteger(offset) || offset<0 || offset>=sample.pcm.length)
    throw Error('Invalid DAC preview offset.');
  const dac=initDAC({tracks:[{label:'DAC'}],dac:new Map([[key,sample]])},write);
  triggerDAC(dac,key);
  dac.index=offset;
  return {dac,ended:false};
}

export function renderDrum(clock,chip) {
  const rate=chip.sampleRate();
  const out=renderDAC(clock.dac,chip,Math.round(rate/60),rate);
  clock.ended=!clock.dac.active;
  return out;
}

// One context per audition. Suspension freezes both queued PCM and monitor time.
export function audition(song,volume,display,finish,drum=null,mix) {
  const ctx=new AudioContext();
  const gain=ctx.createGain();
  gain.gain.value=volume;
  gain.connect(ctx.destination);
  const queue=[],writes=[],monitor=drum?null:chipState();
  let samples=0;
  function log(port,reg,value) {
    monitor?.write(port,reg,value);
    if(port===0 && reg===0x2a) { samples++; return; }
    if(writes.length===24) writes.shift();
    writes.push([clock?.frame ?? 0,port,reg,value]);
  }
  let chip,psg,clock,timer,closed=false,next=0;
  function close() {
    if(closed) return;
    closed=true;
    clearInterval(timer);
    chip?.dispose();
    psg?.dispose();
    ctx.close().catch(()=>{});
  }
  function pump() {
    if(closed || ctx.state!=='running') return;
    try {
      const now=ctx.currentTime;
      let visible;
      while(queue.length && queue[0].time<=now) visible=queue.shift();
      if(visible) display?.(visible.snapshot);
      if(clock.ended && now>=next) return finish();
      next=Math.max(next,now+0.005);
      while(!clock.ended && next<now+(drum?0.045:0.12)) {
        // Match the playhead to audible buffers, not the render-ahead cursor.
        if(drum) queue.push({time:next,snapshot:clock.dac.index});
        samples=0;
        const {left,right}=drum?renderDrum(clock,chip):renderFrame(clock,chip,psg,mix);
        const buffer=ctx.createBuffer(2,left.length,chip.sampleRate());
        buffer.copyToChannel(left,0);
        buffer.copyToChannel(right,1);
        const source=ctx.createBufferSource();
        source.buffer=buffer;
        source.connect(gain);
        source.start(next);
        if(drum) {
          next+=buffer.duration;
          continue;
        }
        // Only retain the monitor fields, never the mutable driver or WASM views.
        const tracks=clock.tracks.map(t=>({
          label:t.label,pc:t.pc,last:t.last,lastFrame:t.lastFrame,stopped:t.stopped,
          wait:t.wait,divider:t.divider,depth:t.stack.length,voice:t.fm?.voiceId ?? t.psg?.voiceId ?? t.voiceId ?? t.envelope,
          drum:t.label==='DAC' && clock.dac?.event,
          key:t.label==='DAC' ? clock.dac?.active : t.fm?.key ?? t.psg?.key ?? t.key,level:t.psg?.level ?? t.level,skipped:t.psg?.skipped,noise:t.psg?.latch===0xe0 || !!t.noise
        }));
        const {frame,ticks,tempo,accumulator,ended,restore,oneUp,fadeFrames}=clock;
        const slots={};
        if(clock.specialFM4) slots.FM4=clock.specialFM4.effectName;
        for(const [label,track] of clock.effects) slots[label]=track.effectName;
        queue.push({time:next,snapshot:{chip:monitor.snapshot(),writes:writes.slice(),samples,oneUp,fadeFrames,slots,frame,ticks,tempo,accumulator,ended,restore,tracks}});
        next+=buffer.duration;
      }
    } catch(error) { finish(error); }
  }
  async function start(solo) {
    const [,module]=await Promise.all([ctx.resume(),import('../generated/ym2612_wasm.js')]);
    if(closed) return;
    chip=await createYm2612(ymFactory(module.default));
    if(closed) { chip.dispose(); return; }
    chip.reset();
    if(!drum && song.psg) {
      const {default:moduleFactory}=await import('../generated/segapsg_wasm.js');
      if(closed) return;
      psg=await SegaPSG.create({moduleFactory:psgFactory(moduleFactory),sampleRate:chip.sampleRate()});
      if(closed) { psg.dispose(); return; }
      psg.reset();
    }
    const write=(reg,value,port=0)=>{
      log(port,reg,value);
      chip.writeRegister(reg,value,port);
    };
    clock=drum ? startDrum(drum.key,drum.sample,write,drum.offset)
      : startClock(song,write,psg ? value=>{ log(2,0,value); psg.write(value); } : null);
    if(solo) queueEffect(clock,solo.effect,solo.bank);
    timer=setInterval(pump,16);
    pump();
  }
  return {start,close,
    interruptSonic3:()=>!clock?.ended && clock?.interrupt?.(),
    canTriggerSonic3:()=>!!clock?.trigger && !clock.ended,
    triggerSonic3:effect=>{
      if(!clock?.trigger || clock.ended) throw Error('Playback has ended.');
      return clock.trigger(effect);
    },
    oneUp:cue=>startOneUp(clock,cue),trigger:(effect,bank,report)=>queueEffect(clock,effect,bank,undefined,report),pause:()=>ctx.suspend(),resume:()=>ctx.resume(),
    volume:value=>gain.gain.setTargetAtTime(value,ctx.currentTime,0.01)};
}
