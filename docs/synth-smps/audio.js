// SPDX-License-Identifier: BSD-3-Clause
import {createYm2612} from '../js/ym2612.js';
import {advance,startClock} from './clock.js';

export function renderFrame(clock,chip) {
  advance(clock);
  const rate=chip.sampleRate();
  const n=Math.round(clock.frame*rate/60)-Math.round((clock.frame-1)*rate/60);
  return chip.generateStereoView(n);
}

// One context per audition. Suspension freezes both queued PCM and monitor time.
export function audition(song,volume,display,finish) {
  const ctx=new AudioContext();
  const gain=ctx.createGain();
  gain.gain.value=volume;
  gain.connect(ctx.destination);
  const queue=[];
  let chip,clock,timer,closed=false,next=0;
  function close() {
    if(closed) return;
    closed=true;
    clearInterval(timer);
    chip?.dispose();
    ctx.close().catch(()=>{});
  }
  function pump() {
    if(closed || ctx.state!=='running') return;
    try {
      const now=ctx.currentTime;
      let visible;
      while(queue.length && queue[0].time<=now) visible=queue.shift();
      if(visible) display(visible.snapshot);
      if(clock.ended && now>=next) return finish();
      next=Math.max(next,now+0.005);
      while(!clock.ended && next<now+0.12) {
        const {left,right}=renderFrame(clock,chip);
        const buffer=ctx.createBuffer(2,left.length,chip.sampleRate());
        buffer.copyToChannel(left,0);
        buffer.copyToChannel(right,1);
        const source=ctx.createBufferSource();
        source.buffer=buffer;
        source.connect(gain);
        source.start(next);
        // Only retain the monitor fields, never the mutable driver or WASM views.
        const tracks=clock.tracks.map(t=>({
          label:t.label,pc:t.pc,last:t.last,lastFrame:t.lastFrame,stopped:t.stopped,
          wait:t.wait,divider:t.divider,depth:t.stack.length,voice:t.fm?.voiceId,key:t.fm?.key
        }));
        const {frame,ticks,tempo,accumulator,ended,restore}=clock;
        queue.push({time:next,snapshot:{frame,ticks,tempo,accumulator,ended,restore,tracks}});
        next+=buffer.duration;
      }
    } catch(error) { finish(error); }
  }
  async function start() {
    const [,module]=await Promise.all([ctx.resume(),import('../generated/ym2612_wasm.js')]);
    if(closed) return;
    chip=await createYm2612(module.default);
    if(closed) { chip.dispose(); return; }
    chip.reset();
    clock=startClock(song,(...args)=>chip.writeRegister(...args));
    timer=setInterval(pump,16);
    pump();
  }
  return {start,close,pause:()=>ctx.suspend(),resume:()=>ctx.resume(),
    volume:value=>gain.gain.setTargetAtTime(value,ctx.currentTime,0.01)};
}
