// SPDX-License-Identifier: BSD-3-Clause
import {ymFactory,psgFactory} from './chip_modules.js';
import {createYm2612} from '../js/ym2612.js';
import {SegaPSG} from '../js/segapsg.js';
import {initPSG,updatePSG,commandPSG,attenuation} from './psg.js';
import {noteName} from './driver.js';
import {initFM,updateFM,writeVoice} from './fm.js';

// One isolated FM channel. Changing the voice does not retrigger the envelope.
export function previewTrack(bytes,write,sonic1=false) {
  const t={label:'FM1',volume:0,transpose:0};
  t.fm=initFM(t,sonic1);
  t.fm.voice=bytes;
  const refresh=()=>writeVoice(t,write);
  return {refresh,play(event) {
    if(event) refresh();
    t.event=event;
    updateFM(t,write,true);
  }};
}

// Use the project period table and a private envelope slot. The first step
// is already written by the trigger, before the first PCM block.
export function previewPSG({periods,values,base},write) {
  const t={label:'PSG1',volume:0,envelope:1,transpose:0};
  const p=t.psg=initPSG(t,{periods,envelopes:[null,values]},write);
  function stop() { commandPSG(p,{op:0xf2,raw:[0xf2]}); }
  return {
    play(event) {
      if(!event || !values.length) return stop();
      t.event=event;
      p.volume=base();
      updatePSG(t,true);
    },
    tick() { if(p.key) updatePSG(t,false); },
    refresh() {
      if(!p.key) return;
      if(!values.length) return stop();
      // Recompute the current level without advancing or restarting the note.
      p.volume=base();
      p.index=Math.min(p.index,values.length);
      p.level=attenuation(p.volume,values[p.index-1]);
      write(p.latch|16|p.level);
    }
  };
}

export function previewAudio(bytes,{volume,mix,psg,makeTrack,trace,sonic1},onReady,onError) {
  const ctx=new AudioContext(), gain=ctx.createGain();
  gain.connect(ctx.destination);
  let chip,track,timer,closed=false,event,next=0,until=0;
  function close() {
    if(closed) return;
    closed=true;
    clearInterval(timer);
    chip?.dispose();
    ctx.close().catch(()=>{});
  }
  function fail(error) {
    if(closed) return;
    close();
    onError(error);
  }
  function pump() {
    if(!track || closed || ctx.state!=='running') return;
    try {
      const now=ctx.currentTime;
      if(track.ended || (!event && now>=until)) {
        clearInterval(timer);
        timer=null;
        if(!track.ended) chip.reset();
        return;
      }
      gain.gain.value=volume.valueAsNumber/100*mix[psg?'psg':'fm'];
      next=Math.max(now+0.002,next);
      const rate=chip.sampleRate(), n=Math.round(rate/(psg || makeTrack?60:100));
      while(!track.ended && next<now+0.035) {
        const {left,right}=track.render?.(chip,n,rate) ?? chip.generateStereoView(n);
        trace?.advance();
        track.tick?.();
        const buffer=ctx.createBuffer(2,n,rate);
        buffer.copyToChannel(left.subarray(0,n),0);
        buffer.copyToChannel(right.subarray(0,n),1);
        const node=ctx.createBufferSource();
        node.buffer=buffer;
        node.connect(gain);
        node.start(next);
        next+=buffer.duration;
      }
    } catch(error) { fail(error); }
  }
  function play(note) {
    event=note;
    if(!track || closed) return;
    track.play(event);
    if(!note) until=ctx.currentTime+(psg?0:2);
    timer??=setInterval(pump,10);
    pump();
  }
  async function start() {
    const [,module]=await Promise.all([ctx.resume(),psg?import('../generated/segapsg_wasm.js'):import('../generated/ym2612_wasm.js')]);
    if(closed) return;
    chip=psg?await SegaPSG.create({moduleFactory:psgFactory(module.default),sampleRate:44100}):await createYm2612(ymFactory(module.default));
    if(closed) { chip.dispose(); return; }
    chip.reset();
    const write=psg?value=>chip.write(value):(reg,value,port)=>chip.writeRegister(reg,value,port);
    track=makeTrack?makeTrack(write):psg?previewPSG(psg,write):previewTrack(bytes,write,sonic1);
    onReady();
    if(event) play(event);
  }
  start().catch(fail);
  return {play,close,refresh(){ if(event && track && !closed) track.refresh(); }};
}

export function mountPreview(root,bytes,options) {
  const {psg,showError}=options;
  root.prepend(document.getElementById('draftKeyboard'));
  const available=index=>!psg || (psg.noteCount!=null?index<psg.noteCount:index<psg.periods.length && !(psg.periods[index]&0x8000));
  const keys=root.querySelector('[data-keys]'), label=root.querySelector('[data-note]');
  keys.setAttribute('aria-label',(psg?'PSG':'FM')+' draft keyboard');
  const down=root.querySelector('[data-down]'), up=root.querySelector('[data-up]');
  const controller=new AbortController();
  const listen=(el,name,fn)=>el.addEventListener(name,fn,{signal:controller.signal});
  const status=root.querySelector('[data-preview]');
  let octave=3,held=null,audio;
  function paint() {
    down.disabled=octave===0;
    up.disabled=octave===(psg?5:6);
    label.textContent=noteName(0x81+octave*12+(held?.index??0));
    for(const [i,key] of [...keys.children].entries()) {
      key.setAttribute('aria-pressed',String(held?.index===i));
      key.disabled=!available(octave*12+i);
      key.title=noteName(0x81+octave*12+i);
    }
  }
  function release() {
    if(!held) return;
    held=null;
    audio?.play(null);
    paint();
  }
  function press(index,id) {
    if(!available(octave*12+index)) return;
    try {
      if(!audio) {
        status.textContent='Loading…';
        const ready=()=>{status.textContent='Try draft';};
        audio=previewAudio(bytes,options,ready,error=>{ready(); audio=null; release(); showError(error);});
      }
      held={index,id};
      audio.play(0x81+octave*12+index);
      paint();
    } catch(error) { status.textContent='Try draft'; release(); showError(error); }
  }
  down.onclick=()=>{release(); octave--; paint();};
  up.onclick=()=>{release(); octave++; paint();};
  const letters='AWSEDFTGYHUJK';
  keys.replaceChildren();
  for(const [index,key] of [...letters].entries()) {
    const button=document.createElement('button');
    button.textContent=key;
    if([1,3,6,8,10].includes(index)) button.className='sharp';
    button.onpointerdown=e=>{
      if(e.button!==0) return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      press(index,e.pointerId);
    };
    button.onlostpointercapture=e=>{ if(held?.id===e.pointerId) release(); };
    keys.append(button);
  }
  listen(window,'keydown',e=>{
    if(e.repeat || e.metaKey || e.ctrlKey || e.altKey || !root.getClientRects().length ||
       e.target.closest?.('input,select,textarea,[contenteditable]')) return;
    const index=letters.indexOf(e.code.replace(/^Key/,''));
    if(index<0 || !e.code.startsWith('Key')) return;
    e.preventDefault();
    press(index,e.code);
  });
  listen(window,'keyup',e=>{ if(held?.id===e.code) release(); });
  listen(window,'blur',release);
  paint();
  return {refresh:()=>audio?.refresh(),stop(){release(); audio?.close(); audio=null; status.textContent='Try draft';},
    dispose(){controller.abort(); this.stop();}};
}
