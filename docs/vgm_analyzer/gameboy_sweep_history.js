// SPDX-License-Identifier: BSD-3-Clause
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';

const windowFrames=22050;

// Follow CH1 gate and frequency updates in mame-gameboy/gameboy_apu.cpp.
export function createDmgSweepCursor(buffer,chipIndex=0){
  const regs=new Uint8Array(5), pitches=new Float32Array(windowFrames);
  let clock,power,on,sweep,negativeUsed,shadow,frequency,count,length,countLength;
  let phase,frameStep,frameCycle,time,overflow,lastHz;
  function stop(isOverflow=false){
    if(on)overflow=isOverflow?time:null;
    on=false;
  }
  function candidate(){
    negativeUsed=Boolean(regs[0]&8);
    const delta=shadow>>(regs[0]&7);
    const next=shadow+(negativeUsed?-delta:delta);
    if(next>2047)stop(true);
    return next;
  }
  function lengthTick(){
    if(regs[4]&64){
      length=(length+1)&63;
      if(!length){stop();countLength=false;}
    }
  }
  function sequencer(){
    frameStep=(frameStep+1)&7;
    if(frameStep===2 || frameStep===6){
      count=(count-1)&7;
      if(!count){
        count=(regs[0]>>4)&7;
        if(sweep && count){
          const next=candidate();
          if(on && (regs[0]&7)){
            frequency=shadow=next;
            regs[3]=next&255;regs[4]=(regs[4]&248)|(next>>8);
          }
          candidate(); // The second check can close the gate immediately.
        }
      }
    }
    if(!(frameStep&1))lengthTick();
  }
  function write(r,v){
    if(r===22){
      power=Boolean(v&128);
      if(!power){on=false;regs.fill(0);frequency=shadow=0;negativeUsed=countLength=false;overflow=lastHz=null;}
      return;
    }
    if(r>4 || (!power && r!==1))return;
    const old=regs[r];regs[r]=v;
    if(r===0 && (old&8) && !(v&8) && negativeUsed)stop();
    if(r===1){length=v&63;countLength=true;}
    if(r===2 && !(v&248))stop();
    if(r===4 || (r===3 && !sweep))frequency=regs[3]+((regs[4]&7)<<8);
    if(r!==4)return;
    if(!(old&64) && !(frameStep&1) && countLength)lengthTick();
    if(v&128){
      overflow=lastHz=null;on=Boolean(regs[2]&248);
      count=(regs[0]>>4)&7;negativeUsed=false;countLength=true;
      shadow=frequency;sweep=Boolean(count || (regs[0]&7));
      if(regs[0]&7)candidate();
      if(!length && !(frameStep&1))lengthTick();
    }
  }
  return createStreamMonitorCursor(buffer,{
    targets:{},
    reset(header){
      clock=header.gameBoyDmgClock&0x3fffffff;
      power=on=sweep=negativeUsed=countLength=false;
      frameStep=frameCycle=phase=time=length=count=shadow=frequency=0;
      overflow=lastHz=null;regs.fill(0);pitches.fill(0);
    },
    onEvent(e){if(e.type==='gameboy-dmg-write' && e.chipIndex===chipIndex)write(e.register,e.value);},
    advance(frames,end){
      for(let i=end-frames;i<end;i++){
        time=i;
        const ticks=Math.ceil((clock-phase)/44100);
        phase+=ticks*44100-clock;
        if(power){
          frameCycle+=ticks;
          while(frameCycle>=8192){frameCycle-=8192;sequencer();}
        }
        if(on)lastHz=clock/(32*(2048-frequency));
        pitches[i%windowFrames]=on?lastHz:0;
      }
      time=end;
    },
    snapshot:end=>({end,pitches,on,lastHz,overflow}),
  });
}

function drawSweep(canvas,{end,pitches,overflow}){
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  ctx.fillStyle='#10191a';ctx.fillRect(0,0,w,h);
  let low=Infinity,high=0;
  for(const hz of pitches)if(hz){low=Math.min(low,hz);high=Math.max(high,hz);}
  const span=Math.max(1,Math.log2(high/low)),y=hz=>h-3-(h-6)*Math.log2(hz/low)/span;
  ctx.strokeStyle='#a5df69';ctx.beginPath();
  let previous=0;
  for(let i=0;i<pitches.length;i++){
    const hz=pitches[(end+i)%pitches.length],x=i*w/pitches.length;
    if(hz!==previous){
      if(previous)ctx.lineTo(x,y(previous));
      if(hz){if(previous)ctx.lineTo(x,y(hz));else ctx.moveTo(x,y(hz));}
      previous=hz;
    }
  }
  if(previous)ctx.lineTo(w,y(previous));
  ctx.stroke();
  if(overflow!==null && overflow>=end-windowFrames && overflow<=end){
    ctx.fillStyle='#ffa14c';ctx.fillRect(Math.min(w-1,Math.floor(w*(1-(end-overflow)/windowFrames))),0,1,h);
  }
}

export function mountDmgSweep(root,buffer,getChip){
  root.innerHTML='<label><input type="checkbox"> Show sweep history · last 500 ms</label><div hidden><output></output><br><canvas width="320" height="64" style="max-width:100%" aria-label="CH1 sweep frequency history"></canvas></div>';
  const toggle=root.querySelector('input'),panel=root.querySelector('div'),out=root.querySelector('output'),plot=root.querySelector('canvas');
  let cursor,index,drawn;
  toggle.onchange=()=>{cursor=null;panel.hidden=!toggle.checked;plot.hidden=true;out.textContent='Reading sweep…';};
  return {root,render(position,loop){
    if(!toggle.checked)return;
    if(!cursor || index!==getChip()){
      index=getChip();cursor=createDmgSweepCursor(buffer,index);drawn=-1;
    }
    const s=cursor.read(Math.max(0,Math.floor(position)),loop);
    if(!s){drawn=-1;plot.hidden=true;out.textContent='Reading sweep…';return;}
    if(drawn===s.end)return;
    drawn=s.end;plot.hidden=false;
    const hz=s.lastHz===null?'':s.lastHz.toFixed(1)+' Hz';
    out.textContent=s.on?hz:s.overflow!==null?'Sweep overflow · '+(s.overflow/44100).toFixed(3)+' s'+(hz?' · Last '+hz:''):'CH1 off';
    drawSweep(plot,s);
  }};
}
