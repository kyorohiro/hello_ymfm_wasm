// SPDX-License-Identifier: BSD-3-Clause
import {visitAdpcmAFrames} from '../js/adpcm_a_sample.js';
import {adpcmBPlaybackFrames,visitAdpcmBFrames} from '../js/adpcm_b_sample.js';
import {drawWave} from '../synth-cps1/sample-view.js';
import {rhythmNames,opnaAddressUnit,opnaPrescaleAfterWrite,createOpnaWritePort} from './opn_adpcm_monitor.js';
import {createPcmMonitorCursor} from './pcm_monitor_cursor.js';

function loadPages(pages,event) {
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

function wavePeaks(bytes,visit,frames=bytes.length*2) {
  const columns=Math.min(128,frames);
  const min=new Float32Array(columns).fill(1),max=new Float32Array(columns).fill(-1);
  visit(bytes,(sample,frame)=>{
    const col=Math.floor(frame*columns/frames);min[col]=Math.min(min[col],sample);max[col]=Math.max(max[col],sample);
  });
  return {min,max};
}

// ADPCM-A start/end registers address 256-byte units. Keep the first unit
// as it was at key-on, even if a later upload overwrites the same ROM address.
export function createAdpcmAHitCursor(buffer, chipIndex) {
  const pages=new Map(), starts=new Uint16Array(6), hits=Array(6);
  const cursor=createPcmMonitorCursor(buffer,()=>{
    pages.clear(); starts.fill(0); hits.fill(null);
  },event=>{
    if ((event.chipIndex ?? 0)!==chipIndex) return;
    if (event.type==='ym2610-rom-data' && event.romType===0) {
      loadPages(pages,event);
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
        wave=wavePeaks(hit.bytes,visitAdpcmAFrames);summaries.set(hit,wave);
      }
      drawWave(plot,wave.min,wave.max);last[i]=hit;
    });
  }};
}

export function createAdpcmBWaveCursor(buffer,chipIndex) {
  const pages=new Map(),registers=new Uint8Array(16);
  let hit,clock;
  const cursor=createPcmMonitorCursor(buffer,header=>{
    clock=header.ym2610Clock & 0x3fffffff;
    pages.clear();registers.fill(0);hit=null;
  },event=>{
    if((event.chipIndex ?? 0)!==chipIndex)return;
    if(event.type==='ym2610-rom-data' && event.romType===1)loadPages(pages,event);
    if(event.type!=='ym2610-write' || event.port!==0 || event.register<0x10 || event.register>0x1b)return;
    const r=event.register-0x10;
    registers[r]=event.value;
    if(r===0 && (event.value&0x81)===0x80){
      const start=registers[2] | registers[3]<<8;
      const end=registers[4] | registers[5]<<8;
      hit={address:start*256,page:pages.get(start),reachesEnd:start===end};
    }
  });
  return {seek:cursor.seek,get hit(){return hit;},get deltaN(){return registers[9] | registers[10]<<8;},
    get rate(){return clock/144*this.deltaN/65536;}};
}

export function createOpnaDeltaWaveCursor(buffer,chipIndex) {
  const ram=new Uint8Array(0x200000), supplied=new Uint8Array(ram.length);
  const regs=new Uint8Array(16);
  let clock,prescale,hit,writePort;
  function capture() {
    const unit=opnaAddressUnit(regs[1]);
    const start=(regs[2] | regs[3]<<8)*unit;
    const end=((regs[4] | regs[5]<<8)+1)*unit-1;
    const limit=((regs[12] | regs[13]<<8)+1)*unit-1;
    const bytes=new Uint8Array(256);
    let address=start;
    for(let i=0;i<bytes.length;i++){
      if(!supplied[address])return {address:start};
      bytes[i]=ram[address];
      if(address===end)return {address:start,page:{bytes:bytes.subarray(0,i+1)},reachesEnd:true};
      address=address===limit ? 0 : address+1;
    }
    return {address:start,page:{bytes},reachesEnd:false};
  }
  const cursor=createPcmMonitorCursor(buffer,header=>{
    clock=header.ym2608Clock & 0x3fffffff;prescale=6;hit=null;
    supplied.fill(0);regs.fill(0);regs[12]=regs[13]=255;writePort=createOpnaWritePort();
  },event=>{
    if((event.chipIndex ?? 0)!==chipIndex)return;
    if(event.type==='ym2608-adpcm-b-data'){
      ram.set(event.data,event.offset);supplied.fill(1,event.offset,event.offset+event.data.length);
    }
    if(event.type!=='ym2608-write')return;
    const {register:r,value}=event;
    if(event.port===0){prescale=opnaPrescaleAfterWrite(prescale,r);return;}
    if(r>=16)return;
    regs[r]=value;
    const offset=writePort(regs,r);
    if(offset!==undefined){ram[offset]=value;supplied[offset]=1;}
    if(r===0 && (value&0x81)===0x80){
      hit=(value&0x60)===0x20 ? capture() : {mode:value&0x40 ? 'Recording' : 'CPU-driven playback'};
    }
  });
  return {seek:cursor.seek,get hit(){return hit;},get deltaN(){return regs[9] | regs[10]<<8;},
    get rate(){return clock/(24*prescale)*this.deltaN/65536;},get prescale(){return prescale;}};
}

export function mountAdpcmBWave(root,buffer,getChipIndex,getKind=()=>'ym2610') {
  const details=root.querySelector('[data-delta-wave]'),plot=details.querySelector('canvas'),status=details.querySelector('output');
  details.hidden=false;details.open=false;
  let cursor,chip,kind,drawn,drawnEnd;
  details.ontoggle=()=>{
    if(!details.open){cursor=null;drawn=null;plot.hidden=true;status.textContent='';}
  };
  return {root,render(position,looping){
    if(!details.open || details.hidden)return;
    const index=getChipIndex();
    const selectedKind=getKind();
    if(!cursor || index!==chip || kind!==selectedKind){
      chip=index;kind=selectedKind;
      cursor=kind==='ym2608' ? createOpnaDeltaWaveCursor(buffer,index) : createAdpcmBWaveCursor(buffer,index);
    }
    if(!cursor.seek(Math.max(0,Math.floor(position)),looping)){
      plot.hidden=true;status.textContent='Reading ADPCM-B commands…';return;
    }
    const hit=cursor.hit,page=hit?.page;
    plot.hidden=!page || Boolean(page.present);
    const reachesEnd=hit?.reachesEnd;
    const frames=plot.hidden ? 0 : reachesEnd ? adpcmBPlaybackFrames(page.bytes.length) : page.bytes.length*2;
    const source=!hit ? 'No start yet' : hit.mode ?? ('Last start 0x'+hit.address.toString(16).toUpperCase().padStart(6,'0')+
      (plot.hidden ? ' · Sample data unavailable' : (reachesEnd ? ' · ' : ' · first ')+frames+' samples'));
    const text='Delta-N '+cursor.deltaN+' · '+cursor.rate.toFixed(1)+' Hz'+(cursor.prescale ? ' · Prescaler '+cursor.prescale : '')+' · '+source;
    if(status.textContent!==text)status.textContent=text;
    if(!plot.hidden && (drawn!==page || drawnEnd!==reachesEnd)){
      const wave=wavePeaks(page.bytes,(bytes,visit)=>visitAdpcmBFrames(bytes,visit,{opnaPlayback:reachesEnd}),frames);
      drawWave(plot,wave.min,wave.max);drawn=page;drawnEnd=reachesEnd;
    }
  }};
}

// Fixed byte ranges from ym2608::device_reset in src/ymfm_opn.cpp.
// Each instrument starts with its own reset ADPCM-A predictor.
const rhythmOffsets=[0,0x1c0,0x440,0x1b80,0x1d00,0x1f80,0x2000];
export function mountOpnaRhythmWaves(root,requestRender) {
  const toggle=root.querySelector('[data-rhythm-waves]');
  const status=root.querySelector('[data-rhythm-wave-status]');
  const body=root.querySelector('tbody');
  const cache=new WeakMap();
  toggle.onchange=requestRender;
  return {
    reset(){
      toggle.checked=false;status.hidden=true;
      body.querySelectorAll('canvas').forEach(plot=>{plot.hidden=true;});
    },
    render(rom,name){
      status.hidden=!toggle.checked;
      if(toggle.checked){
        const text=rom ? name : 'Import an 8 KiB YM2608 rhythm ROM to view waveforms.';
        if(status.textContent!==text)status.textContent=text;
      }
      Array.from(body.rows).forEach((row,i)=>{
        let plot=row.cells[0].querySelector('canvas');
        if(!toggle.checked || !rom){if(plot)plot.hidden=true;return;}
        if(!plot){
          plot=document.createElement('canvas');plot.width=128;plot.height=24;
          plot.setAttribute('aria-label',rhythmNames[i]+' rhythm waveform');
          row.cells[0].append(plot);
        }
        plot.hidden=false;
        if(cache.get(plot)===rom)return;
        const bytes=rom.subarray(rhythmOffsets[i],rhythmOffsets[i+1]);
        const wave=wavePeaks(bytes,visitAdpcmAFrames);
        drawWave(plot,wave.min,wave.max);cache.set(plot,rom);
      });
    }
  };
}
