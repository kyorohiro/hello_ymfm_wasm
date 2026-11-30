// SPDX-License-Identifier: BSD-3-Clause
import {LENGTH_TABLE} from '../synth-2a03/preset.js';

// Half-frame CPU cycle positions used by the Analyzer's NES playback engine.
const ntsc = [[14913,29829,29830],[14913,37281,37282]];
const pal = [[16627,33253,33254],[16627,41565,41566]];

export function createPulseLengths(clock=1789773){
  return {clock,cyclesPerFrame:Math.floor(1024*clock/44100),remainder:0,parity:0,position:0,
    mode:0,enabled:0,remaining:[0,0],halt:[false,false],expired:[false,false]};
}

function halfFrame(state,offset,onExpire){
  for(let ch=0;ch<2;ch++){
    if(state.remaining[ch] && !state.halt[ch] && --state.remaining[ch]===0){
      state.expired[ch]=true;
      onExpire?.(ch,offset);
    }
  }
}

export function writePulseLength(state,r,v,onExpire){
  if(r===0x17){
    state.mode=v>>>7;
    state.position=-7+((state.parity+1)&1);
    if(state.mode)halfFrame(state,0,onExpire);
  }else if(r===0x15){
    state.enabled=v&3;
    for(let ch=0;ch<2;ch++)if(!(v&(1<<ch))){
      state.remaining[ch]=0;
      state.expired[ch]=false;
    }
  }else if(r===0 || r===4){
    state.halt[r>>2]=Boolean(v&32);
  }else if((r===3 || r===7) && (state.enabled&(1<<(r>>2)))){
    state.remaining[r>>2]=LENGTH_TABLE[v>>3];
    state.expired[r>>2]=false;
  }
}

export function advancePulseLengths(state,frames,onExpire){
  const {cyclesPerFrame,remainder}=state;
  const cycles=Math.ceil((frames*cyclesPerFrame-remainder)/1024);
  const [first,second,period]=(state.clock<1700000?pal:ntsc)[state.mode];
  for(let base=-state.position;base+first<=cycles;base+=period){
    for(const at of [base+first,base+second]){
      if(at>0 && at<=cycles){
        const offset=Math.floor(((at-1)*1024+remainder)/cyclesPerFrame)+1;
        halfFrame(state,offset,onExpire);
      }
    }
  }
  state.remainder=remainder+cycles*1024-frames*cyclesPerFrame;
  state.position=(state.position+cycles)%period;
  state.parity=(state.parity+cycles)&1;
}
