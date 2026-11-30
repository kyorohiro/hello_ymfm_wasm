// SPDX-License-Identifier: BSD-3-Clause
import {createPsgMonitor,applyPsgWrite} from './psg_monitor.js';
import {createStreamMonitorCursor} from './stream_monitor_cursor.js';
import {mountChannelLevelHistory} from './channel_level_history.js';

const frames = 4410;
const voices = ['Tone 1','Tone 2','Tone 3','Noise'];

export function createPsgVolumeCursor(buffer,chipIndex=0) {
  let state;
  const rings = voices.map(() => new Float32Array(frames));
  const target = {write:value => applyPsgWrite(state,value,0)};
  const ignore = {write(){},writeRegister(){}};
  return createStreamMonitorCursor(buffer,{
    targets:{psg:chipIndex===0 ? target : ignore, resolveChip:() => ignore},
    onEvent(event) {
      if(event.type==='psg-write' && (event.chipIndex??0)===chipIndex) target.write(event.value);
    },
    reset() {
      state=createPsgMonitor('psg');
      for(const ring of rings) ring.fill(-1);
    },
    advance(count,end) {
      const start=(end-count)%frames, first=Math.min(count,frames-start);
      rings.forEach((ring,ch)=>{
        // Display the 16 written attenuation steps, with silence at the bottom.
        const height=1-2*state.registers[2*ch+1]/15;
        ring.fill(height,start,start+first);
        if(first<count) ring.fill(height,0,count-first);
      });
    },
    snapshot:end=>({rings,end,levels:voices.map((_,i)=>state.registers[2*i+1])}),
  });
}

export function mountPsgVolumeHistory(root,buffer,chipIndex) {
  return mountChannelLevelHistory(root,voices,'Show volume history','Attenuation',()=>createPsgVolumeCursor(buffer,chipIndex));
}
