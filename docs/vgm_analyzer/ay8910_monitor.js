import {createStreamMonitorCursor} from './stream_monitor_cursor.js';
import {drawSampleWindow} from './sample_window.js';

export function createAyEnvelopeCursor(buffer) {
  const registers=new Uint8Array(16), ring=new Float32Array(4410);
  let clock,tickDuration,tickRemaining,mask,periodScale,count,step,attack,alternate,hold,holding;
  function writeRegister(register,value) {
    registers[register]=value;
    if(register!==13)return;
    // The AY core restarts the shape but retains the period counter.
    attack=value&4 ? mask : 0;
    alternate=value&8 ? Boolean(value&2) : Boolean(attack);
    hold=!(value&8) || Boolean(value&1);
    step=mask;
    holding=false;
  }
  function advanceSteps(steps) {
    if(steps<=step){step-=steps;return;}
    const afterWrap=steps-step-1;
    if(hold){
      if(alternate)attack^=mask;
      step=0;holding=true;
    }else{
      const wraps=1+Math.floor(afterWrap/(mask+1));
      if(alternate && (wraps&1))attack^=mask;
      step=mask-(afterWrap&mask);
    }
  }
  return createStreamMonitorCursor(buffer,{
    targets:{ay8910:{writeRegister}},
    reset(header){
      const ym=header.ay8910Type===0x10;
      mask=ym?31:15;periodScale=ym?1:2;
      clock=header.ay8910Clock&0x3fffffff;
      tickDuration=44100*(ym && (header.ay8910Flags&16)?16:8);
      tickRemaining=count=0;
      registers.fill(0);ring.fill(-1);writeRegister(13,0);
    },
    advance(frames,end){
      const period=Math.max(1,(registers[11]+256*registers[12])*periodScale);
      for(let i=end-frames;i<end;i++){
        const ticks=Math.max(0,Math.ceil((clock-tickRemaining)/tickDuration));
        tickRemaining+=ticks*tickDuration-clock;
        if(!holding && ticks){
          // Shortening the period triggers one step on the next tick.
          const first=Math.max(1,period-count);
          if(ticks<first)count+=ticks;
          else{
            const rest=ticks-first;
            const steps=1+Math.floor(rest/period);
            const reachedHold=hold && steps>step;
            advanceSteps(steps);
            count=reachedHold?0:rest%period;
          }
        }
        ring[i%ring.length]=2*(step^attack)/mask-1;
      }
    },
    snapshot:end=>({end,ring,level:step^attack,mask,registers}),
  });
}

export function mountAyEnvelope(root,buffer,createCursor=createAyEnvelopeCursor) {
  const label=document.createElement('label'),toggle=document.createElement('input');
  toggle.type='checkbox';label.append(toggle,' Show shared envelope · last 100 ms');
  const panel=document.createElement('div'),legend=document.createElement('div'),plot=document.createElement('canvas');
  plot.width=320;plot.height=64;plot.style.maxWidth='100%';
  plot.setAttribute('aria-label','Shared envelope level');
  panel.append(legend,plot);root.append(label,panel);panel.hidden=true;
  let cursor,drawn;
  toggle.onchange=()=>{
    cursor=toggle.checked?createCursor(buffer):null;
    drawn=undefined;panel.hidden=!cursor;plot.hidden=true;
    legend.textContent=cursor?'Reading envelope…':'';
  };
  return {root,render(position,looping){
    if(!cursor)return;
    const state=cursor.read(Math.max(0,Math.floor(position)),looping);
    if(!state){drawn=undefined;plot.hidden=true;legend.textContent='Reading envelope…';return;}
    if(drawn===state.end)return;
    drawn=state.end;
    const voices=Array.from('ABC',(name,i)=>{
      const volume=state.registers[8+i];
      return name+' · '+(volume&16?'ENV':'Vol '+(volume&15));
    });
    legend.textContent=voices.join('　')+'　 Envelope '+state.level+'/'+state.mask;
    drawSampleWindow(plot,state.ring,state.end);plot.hidden=false;
  }};
}

export function describeAy8910(registers,clock,type=0,flags=1) {
  const divider=type===0x10 && (flags&16)?2:1;
  return Array.from({length:3},(_,ch)=>{
    const period=registers[ch*2]|((registers[ch*2+1]&15)<<8);
    const tone=!(registers[7]&(1<<ch)),noise=!(registers[7]&(8<<ch));
    const envelope=Boolean(registers[8+ch]&16),volume=registers[8+ch]&15;
    const frequency=clock/(16*divider*Math.max(1,period));
    const midi=69+12*Math.log2(frequency/440);
    return {channel:ch,period,tone,noise,envelope,volume,frequency,
      midi:tone&&(envelope||volume>0)?midi:null};
  });
}
export function mountAy8910Monitor(root,onMute) {
  const regs=new Uint8Array(16), muted=[false,false,false];
  let header={};
  const title=document.createElement('h3');root.append(title);
  const summary=document.createElement('p');root.append(summary);
  let ayMuted=false,opllMuted=false;
  const rows=muted.map((_,ch)=>{
    const row=document.createElement('p'),text=document.createElement('span');
    row.append(`${'ABC'[ch]} · `,text);root.append(row);
    return {text};
  });
  function controls(){
    return [
      {key:'ay',label:'AY / YM2149',muted:ayMuted},
      ...muted.map((value,ch)=>({key:String(ch),label:`CH ${'ABC'[ch]}`,muted:value})),
      ...(header.ym2413Clock?[{key:'opll',label:'YM2413',muted:opllMuted}]:[]),
    ];
  }
  function render(){
    title.textContent=header.ay8910Type===0x10?'YM2149':'AY-3-8910';
    const clock=header.ay8910Clock&0x3fffffff;
    summary.textContent=`Clock: ${clock} Hz · Noise period: ${regs[6]&31} · Envelope period: ${regs[11]|(regs[12]<<8)} · Shape: ${regs[13]&15}`;
    describeAy8910(regs,clock,header.ay8910Type,header.ay8910Flags).forEach((ch,i)=>{
      const note=ch.midi===null?'—':`${['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'][((Math.round(ch.midi)%12)+12)%12]}${Math.floor(Math.round(ch.midi)/12)-1} (${ch.frequency.toFixed(1)} Hz)`;
      rows[i].text.textContent=`Tone: ${ch.tone?'On':'Off'} · Noise: ${ch.noise?'On':'Off'} · ${ch.envelope?'Envelope':'Volume: '+ch.volume} · Tone pitch: ${note}`;
    });
  }
  return {
    render, controls,
    toggle(key){
      if(!controls().some(control=>control.key===key))return;
      if(key==='ay'){ayMuted=!ayMuted;onMute(key,ayMuted);}
      else if(key==='opll'){opllMuted=!opllMuted;onMute(key,opllMuted);}
      else {const ch=Number(key);muted[ch]=!muted[ch];onMute(ch,muted[ch]);}
    },
    load(next){header=next;regs.fill(0);muted.fill(false);ayMuted=opllMuted=false;render();},
    reset(){regs.fill(0);render();},
    write(r,v){regs[r&15]=v;},
    applyMutes(engine){muted.forEach((v,ch)=>engine.setAyChannelMuted(ch,v));engine.setAyMuted(ayMuted);engine.setOpllMuted?.(opllMuted);},
  };
}
