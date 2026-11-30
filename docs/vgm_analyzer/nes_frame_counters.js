// SPDX-License-Identifier: BSD-3-Clause
import ChannelSquare from '../js/nes_apu_vendor/channel-square.js';
import {LENGTH_TABLE} from '../synth-2a03/preset.js';

// Quarter-frame CPU cycle positions used by the Analyzer's NES playback engine.
const ntsc = [[7457,14913,22371,29829],[7457,14913,22371,37281]];
const pal = [[8313,16627,24939,33253],[8313,16627,24939,41565]];

export function createNesFrameCounters(clock=1789773){
  return {clock,cyclesPerFrame:Math.floor(1024*clock/44100),remainder:0,parity:0,position:0,
    mode:0,enabled:0,remaining:[0,0],halt:[false,false],expired:[false,false],
    sweeps:[true,false].map(sqr1=>({sqr1,progTimerMax:0,sweepCounter:0,sweepCounterMax:0,sweepMode:0,
      sweepShiftAmount:0,sweepActive:false,updateSweepPeriod:false,sweepCarry:false})),
    triangle:{length:0,linear:0,reload:0,pending:true,control:false,stopped:null}};
}

export function pulseSweepMuted(s){
  return s.progTimerMax<8 || (!s.sweepMode && s.progTimerMax+(s.progTimerMax>>s.sweepShiftAmount)>2047);
}

function halfFrame(state,offset,onExpire){
  for(let ch=0;ch<2;ch++){
    const sweep=state.sweeps[ch],previous=sweep.progTimerMax;
    // Use the playback core's divider, negate and overflow rules. Plain state survives seek checkpoints.
    ChannelSquare.prototype.clockSweep.call(sweep);
    if(state.remaining[ch] && !state.halt[ch] && --state.remaining[ch]===0){
      state.expired[ch]=true;
      onExpire?.(ch,offset,false);
    }else if(previous!==sweep.progTimerMax && state.remaining[ch])onExpire?.(ch,offset,true);
  }
}

function clockFrame(state,half,offset,onChange){
  const tri=state.triangle;
  const wasOpen=tri.length>0 && tri.linear>0;
  if(tri.pending)tri.linear=tri.reload;
  else if(tri.linear>0)tri.linear--;
  if(!tri.control)tri.pending=false;
  if(half){
    halfFrame(state,offset,onChange);
    if(tri.length>0 && !tri.control)tri.length--;
  }
  const open=tri.length>0 && tri.linear>0;
  if(open!==wasOpen){
    tri.stopped=open?null:tri.linear===0 && tri.length===0?'Length + Linear':tri.linear===0?'Linear':'Length';
    onChange?.(2,offset,open);
  }
}

export function writeNesFrameCounter(state,r,v,onExpire){
  if(r>=0 && r<8){
    const sweep=state.sweeps[r>>2];
    switch(r&3){
      case 1:
        sweep.sweepActive=Boolean(v&128);
        sweep.sweepCounterMax=(v>>4)&7;
        sweep.sweepMode=(v>>3)&1;
        sweep.sweepShiftAmount=v&7;
        sweep.updateSweepPeriod=true;
        break;
      case 2:sweep.progTimerMax=(sweep.progTimerMax&0x700)|v;break;
      case 3:sweep.progTimerMax=(sweep.progTimerMax&255)|((v&7)<<8);break;
    }
  }
  if(r===0x17){
    state.mode=v>>>7;
    state.position=-7+((state.parity+1)&1);
    if(state.mode)clockFrame(state,true,0,onExpire);
  }else if(r===0x15){
    state.enabled=v&7;
    if(!(v&4)){state.triangle.length=0;state.triangle.stopped=null;}
    for(let ch=0;ch<2;ch++)if(!(v&(1<<ch))){
      state.remaining[ch]=0;
      state.expired[ch]=false;
    }
  }else if(r===8){
    state.triangle.control=Boolean(v&128);
    state.triangle.reload=v&127;
  }else if(r===11){
    if(state.enabled&4)state.triangle.length=LENGTH_TABLE[v>>3];
    state.triangle.pending=true;
    state.triangle.stopped=null;
  }else if(r===0 || r===4){
    state.halt[r>>2]=Boolean(v&32);
  }else if((r===3 || r===7) && (state.enabled&(1<<(r>>2)))){
    state.remaining[r>>2]=LENGTH_TABLE[v>>3];
    state.expired[r>>2]=false;
  }
}

export function advanceNesFrameCounters(state,frames,onExpire){
  const {cyclesPerFrame,remainder}=state;
  const cycles=Math.ceil((frames*cyclesPerFrame-remainder)/1024);
  const steps=(state.clock<1700000?pal:ntsc)[state.mode];
  const period=steps[3]+1;
  for(let base=-state.position;base+steps[0]<=cycles;base+=period){
    for(let i=0;i<steps.length;i++){
      const at=base+steps[i];
      if(at>0 && at<=cycles){
        const offset=Math.floor(((at-1)*1024+remainder)/cyclesPerFrame)+1;
        clockFrame(state,Boolean(i&1),offset,onExpire);
      }
    }
  }
  state.remainder=remainder+cycles*1024-frames*cyclesPerFrame;
  state.position=(state.position+cycles)%period;
  state.parity=(state.parity+cycles)&1;
}
