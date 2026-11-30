// SPDX-License-Identifier: BSD-3-Clause
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';
import {opnaPrescaleAfterWrite} from './opn_adpcm_monitor.js';

// Reconstruct the 5-bit generator level, before tone/noise gating and mixing.
// See ssg_engine::clock/output/write and the OPN SSG resampler in ymfm.
export function createOpnEnvelopeCursor(buffer,kind,chipIndex=0) {
  const registers=new Uint8Array(16), ring=new Float32Array(4410);
  const tickThreshold=44100*(kind==='ym2203'?16:32);
  let clock,phase,count,state,prescale;
  function level(){
    const shape=registers[13];
    if(state===32 && (!(shape&8) || (shape&1))){
      return (shape&8) && (Boolean(shape&4)!==Boolean(shape&2)) ? 31 : 0;
    }
    const rising=Boolean(shape&4)!==Boolean((shape&2) && (state&32));
    return (state&31)^(rising?0:31);
  }
  return createStreamMonitorCursor(buffer,{
    targets:{},
    reset(header){
      clock=header[kind+'Clock']&0x3fffffff;
      phase=count=state=0;prescale=6;
      registers.fill(0);ring.fill(-1);
    },
    onEvent(event){
      if(event.type!==kind+'-write' || (event.chipIndex??0)!==chipIndex || event.port)return;
      const reg=event.register;
      if(reg<16){
        registers[reg]=event.value;
        if(reg===13)state=0;
      }else if(kind!=='ym2610')prescale=opnaPrescaleAfterWrite(prescale,reg);
    },
    advance(frames,end){
      const period=Math.max(1,registers[11]+256*registers[12]);
      const hold=!(registers[13]&8) || Boolean(registers[13]&1);
      const increment=clock*(prescale===6?1:prescale===3?2:4);
      for(let i=end-frames;i<end;i++){
        phase+=increment;
        const ticks=Math.floor(phase/tickThreshold);
        phase-=ticks*tickThreshold;
        const first=Math.max(1,period-count);
        if(ticks<first)count+=ticks;
        else{
          const rest=ticks-first;
          count=rest%period;
          const next=state+1+Math.floor(rest/period);
          state=hold?Math.min(32,next):next%64;
        }
        ring[i%ring.length]=2*level()/31-1;
      }
    },
    snapshot:end=>({end,ring,level:level(),mask:31,registers}),
  });
}
