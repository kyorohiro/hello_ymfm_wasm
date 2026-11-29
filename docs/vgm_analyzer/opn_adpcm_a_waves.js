// SPDX-License-Identifier: BSD-3-Clause
import {visitAdpcmAFrames} from '../js/adpcm_a_sample.js';
import {drawWave} from '../synth-cps1/sample-view.js';
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';

// ADPCM-A start/end registers address 256-byte units. Keep the first unit
// as it was at key-on, even if a later upload overwrites the same ROM address.
export function createAdpcmAHitCursor(buffer, chipIndex) {
  const pages=new Map(), starts=new Uint16Array(6), hits=Array(6);
  const cursor=createPcmMonitorCursor(buffer,()=>{
    pages.clear(); starts.fill(0); hits.fill(null);
  },event=>{
    if ((event.chipIndex ?? 0)!==chipIndex) return;
    if (event.type==='ym2610-rom-data' && event.romType===0) {
      for(let i=0;i<event.data.length;){
        const address=event.offset+i, page=address>>>8, offset=address&255;
        const count=Math.min(256-offset,event.data.length-i);
        const chunk=event.data.subarray(i,i+count);
        if(count===256) pages.set(page,{bytes:chunk});
        else {
          const previous=pages.get(page);
          const bytes=previous ? previous.bytes.slice() : new Uint8Array(256);
          bytes.set(chunk,offset);
          const present=previous?.present?.slice() ?? new Uint8Array(256).fill(previous ? 1 : 0);
          present.fill(1,offset,offset+count);
          pages.set(page,{bytes,present:present.every(Boolean) ? null : present});
        }
        i+=count;
      }
    }
    if(event.type!=='ym2610-write' || event.port!==1)return;
    const {register:r,value}=event;
    if(r>=16 && r<22) starts[r-16]=(starts[r-16]&0xff00)|value;
    if(r>=24 && r<30) starts[r-24]=(starts[r-24]&255)|(value<<8);
    if(r===0 && !(value&128)){
      for(let i=0;i<6;i++)if(value&(1<<i))hits[i]=pages.get(starts[i]) ?? null;
    }
  });
  return {seek:cursor.seek,hits};
}

export function mountAdpcmAHitWaves(root,buffer,getChipIndex) {
  const toggle=root.querySelector('[data-adpcm-waves]');
  toggle.checked=false;
  const table=root.querySelector('table'),plots=[],last=[],summaries=new WeakMap();
  let cursor,chip;
  function clear() {
    for(const plot of plots)plot.remove();
    plots.length=last.length=0;
    cursor=null;
  }
  table.querySelectorAll('canvas').forEach(plot=>plot.remove());
  toggle.onchange=()=>{if(!toggle.checked)clear();};
  return {root,render(position,looping){
    if(!toggle.checked)return;
    const index=getChipIndex();
    if(!cursor || index!==chip){chip=index;cursor=createAdpcmAHitCursor(buffer,index);}
    const ready=cursor.seek(Math.max(0,Math.floor(position)),looping);
    Array.from(table.tBodies[0].rows).forEach((row,i)=>{
      let plot=plots[i];
      if(!plot){
        plot=document.createElement('canvas');plot.width=128;plot.height=24;
        plot.setAttribute('aria-label','ADPCM-A CH'+(i+1)+' last hit waveform');
        plot.title='Last start · first 512 decoded samples';
        row.cells[0].append(plot);plots[i]=plot;
      }
      const hit=ready && cursor.hits[i];
      plot.hidden=!hit || Boolean(hit.present);
      if(plot.hidden || last[i]===hit)return;
      let wave=summaries.get(hit);
      if(!wave){
        const min=new Float32Array(128).fill(1),max=new Float32Array(128).fill(-1);
        visitAdpcmAFrames(hit.bytes,(sample,frame)=>{
          const col=frame>>2;min[col]=Math.min(min[col],sample);max[col]=Math.max(max[col],sample);
        });
        wave={min,max};summaries.set(hit,wave);
      }
      drawWave(plot,wave.min,wave.max);last[i]=hit;
    });
  }};
}
