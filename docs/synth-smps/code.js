// SPDX-License-Identifier: BSD-3-Clause
import {codeEditor} from './code_editor.js';
import {instruments} from './instruments.js';
import {ymFactory,psgFactory} from './chip_modules.js';
import {createYm2612} from '../js/ym2612.js';
import {SegaPSG} from '../js/segapsg.js';

export const starter=`const smps = await useSoundChip("smps");
setBpm(120);
smps.fm.setInstrument(CH1, "fm/00.hex", {
  attenuation: 4,
  mod: { delay: 8, speed: 2, delta: 1, steps: 6 }
});
liveLoop("lead", async () => {
  smps.fm.noteOn(CH1, choose(scale("E3", "minorPentatonic", 2)));
  await beat(0.75);
  smps.fm.noteOff(CH1);
  await beat(0.25);
});`;

export function mountCode({volume,mix,pause,renderClock,trace}) {
  const get=id=>document.getElementById(id);
  const editor=get('jsSource'),log=get('jsLog'),state=get('jsState');
  let project,session,onEdit;
  function report(line){ log.textContent=(log.textContent+line+'\n').slice(-4096); log.scrollTop=log.scrollHeight; }
  function stop() {
    if(!session) return;
    const old=session;
    session=null;
    trace.clear();
    clearInterval(old.timer);
    old.runtime?.stop().catch(e=>report(e.message));
    old.fm?.dispose();
    old.psg?.dispose();
    old.ctx.close().catch(()=>{});
    renderClock();
    state.textContent='Stopped';
    get('jsStop').disabled=get('jsApply').disabled=true;
  }
  async function run() {
    pause();
    log.textContent='';
    const song=project.song,source=editor.value;
    const s=session={ctx:new AudioContext()};
    const {ctx}=s;
    renderClock();
    state.textContent='Loading…';
    get('jsStop').disabled=false;
    function fail(e) {
      if(session!==s) return;
      stop();
      state.textContent='Code error';
      report(e.message);
    }
    try {
      const [,runtime,ym,psg]=await Promise.all([ctx.resume(),import('../js/playground_code_runtime.js'),
        import('../generated/ym2612_wasm.js'),song.psg && import('../generated/segapsg_wasm.js')]);
      if(session!==s) return;
      const chip=await createYm2612(ymFactory(ym.default));
      if(session!==s) return chip.dispose();
      s.fm=chip;
      chip.reset();
      const rate=chip.sampleRate();
      if(psg) {
        const tone=await SegaPSG.create({moduleFactory:psgFactory(psg.default),sampleRate:rate});
        if(session!==s) return tone.dispose();
        s.psg=tone;
        tone.reset();
      }
      trace.start();
      const driver=instruments(song,(reg,value,port)=>{
        if(session!==s) return;
        chip.writeRegister(reg,value,port);
        trace.fm(reg,value,port);
      },v=>{
        if(session!==s) return;
        s.psg.write(v);
        trace.psg(v);
      });
      const gain=ctx.createGain();
      gain.connect(ctx.destination);
      let frame=0,next=0;
      function pump() {
        if(session!==s || ctx.state!=='running') return;
        try {
          gain.gain.value=volume.valueAsNumber/100;
          const now=ctx.currentTime;
          next=Math.max(next,now+.002);
          while(next<now+.04) {
            const n=Math.round((frame+1)*rate/60)-Math.round(frame*rate/60);
            frame++;
            const out=driver.render(chip,n,rate),tone=s.psg?.generateStereoView(n);
            const buffer=ctx.createBuffer(2,n,rate);
            for(const [channel,key] of ['left','right'].entries()) {
              const data=buffer.getChannelData(channel);
              for(let i=0;i<n;i++) data[i]=out[key][i]*mix.fm+(tone?tone[key][i]*mix.psg:0);
            }
            trace.advance();
            driver.tick();
            const node=ctx.createBufferSource();
            node.buffer=buffer;
            node.connect(gain);
            node.start(next);
            next+=buffer.duration;
          }
        } catch(e){fail(e);}
      }
      s.runtime=runtime.createPlaygroundCodeRuntime({
        now:()=>ctx.currentTime,ensureReady(){},supportedSoundChips:['smps'],
        useSoundChip:()=>driver.client,onLog:report,
        onState(info) {
          if(session!==s) return;
          state.textContent=info.status;
          get('jsApply').disabled=info.busy||!info.running;
        }
      });
      s.timer=setInterval(pump,10);
      await s.runtime.run(source);
    } catch(e){fail(e);}
  }
  get('jsRun').onclick=()=>run().catch(e=>report(e.message));
  get('jsStop').onclick=stop;
  get('jsApply').onclick=()=>{
    const s=session;
    s.runtime.apply(editor.value).catch(e=>{if(s===session) report(e.message);});
  };
  const view=codeEditor(editor,()=>project.files.keys(),
    apply=>get(apply?'jsApply':'jsRun').click(),()=>{
      if(project.code===editor.value) return;
      project.code=editor.value;
      onEdit();
    });
  return {stop,show:view.show,get active(){return !!session;},bind(p,changed) {
    if(project!==p) {
      log.textContent='';
      state.textContent='Idle';
    }
    const reset=project!==p;
    project=p;
    onEdit=changed;
    p.code??=starter;
    view.set(p.code,reset);
    get('code').disabled=false;
  }};
}
