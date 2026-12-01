// SPDX-License-Identifier: BSD-3-Clause
import {createX1010Cursor,drawX1010Wave} from './x1_010_monitor.js';
import {createX1010Playback} from './x1_010_playback.js';
import {mountSampleInstruments} from './sample_instruments.js';
import {drawInstrumentWave} from './pcm_instrument_samples.js';
import {encodeMonoSampleWav,encodeStereoWav} from './vgm_wav.js';

const hex=n=>'0x'+n.toString(16).toUpperCase();
const equal=(a,b)=>a===b || (a && b && a.length===b.length && a.every((v,i)=>v===b[i]));

// Views into the current memory are only valid until the next register/ROM write.
function describe(cursor,ch){
  const {ram,rom,coverage,clock}=cursor;
  const regs=ram.subarray(ch*8,ch*8+8),[status,id,lo,hi,speed,envId]=regs;
  if(status&2){
    const wave=ram.subarray(4096+id*128,4096+(id+1)*128);
    const envelope=ram.subarray(envId*128,(envId+1)*128);
    return {kind:'Wave',id,envId,speed,once:Boolean(status&4),pitch:(lo+256*hi)>>(status>>>7),
      bytes:wave.length===128?wave:null,envelope:envelope.length===128?envelope:null,clock};
  }
  const start=speed<<12,end=(256-envId)<<12;
  if(start>=end)return null;
  const covered=coverage.ranges.some(([a,b])=>a<=start && end<=b);
  return {kind:'PCM',start,end,rate:Math.max(1,Math.round(clock/512*((lo>>(status>>>7))||4)/16)),
    bytes:covered?rom.subarray(start,end):null};
}

function identity(item){
  return item.kind==='PCM'?['PCM',item.start,item.end].join('/'):['Wave',item.speed,item.once].join('/');
}
function same(a,b){
  return identity(a)===identity(b) && equal(a.bytes,b.bytes) && equal(a.envelope,b.envelope);
}
function snapshot(item){
  return {...item,bytes:item.bytes?.slice()??null,envelope:item.envelope?.slice()};
}
export function x1010InstrumentMatch(cursor,ch){
  const item=describe(cursor,ch),target=item && snapshot(item);
  return candidate=>target && same(candidate,target);
}

export function scanX1010Instruments(buffer,index=0,{pcmOnly=false}={}){
  const items=[],versions=new Map(),pcmSeen=new Set();
  let stored=0,romVersion=-1;
  const cursor=createX1010Cursor(buffer,index,(channel,time)=>{
    if(pcmOnly && (cursor.ram[channel*8]&2))return;
    const item=describe(cursor,channel);
    if(!item)return;
    const key=identity(item);
    if(item.kind==='PCM'){
      if(romVersion!==cursor.romVersion){romVersion=cursor.romVersion;pcmSeen.clear();}
      if(pcmSeen.has(key))return;
      pcmSeen.add(key);
    }
    const previous=versions.get(key)??[];
    if(previous.some(old=>same(old,item)))return;
    stored+=(item.bytes?.length??0)+(item.envelope?.length??0);
    if(items.length>=16384 || stored>64*1024*1024)throw Error('X1-010 instrument scan exceeded the sample storage limit.');
    const saved={...snapshot(item),channel,time};
    items.push(saved);previous.push(saved);versions.set(key,previous);
  });
  return {items,step:()=>cursor.seek(Infinity,false,2048)};
}

export function x1010InstrumentWav(item){
  if(!item?.bytes)return null;
  if(item.kind==='PCM')return encodeMonoSampleWav(item.bytes.length,item.rate,i=>item.bytes[i]/128);
  if(!item.envelope)return null;
  // Replay the two RAM snapshots at first-use pitch on an isolated voice.
  const core=createX1010Playback(item.clock),write=core.x1010Target.writeRegister;
  item.bytes.forEach((v,i)=>write(0x1000+i,v));
  item.envelope.forEach((v,i)=>write(128+i,v));
  write(2,item.pitch&255);write(3,item.pitch>>>8);write(4,item.speed);write(5,1);
  write(0,item.once?7:3);
  const rate=Math.round(core.sampleRate());
  const frames=item.once && item.speed?Math.min(rate*2,Math.ceil(131072/item.speed)):rate*2;
  const {left,right}=core.processFrames(frames);
  return encodeStereoWav(left,right,rate);
}

export function mountX1010Instruments(root,jump,index){
  return mountSampleInstruments(root,jump,{
    name:'X1-010',scan:bytes=>scanX1010Instruments(bytes,index),downloads:[],
    label:h=>h.kind==='PCM'?'PCM · '+hex(h.start)+'–'+hex(h.end):'Wave '+h.id+' · Envelope '+h.envId,
    notice:h=>'First use CH'+(h.channel+1)+' · '+(h.time/44100).toFixed(3)+' s · '+
      (h.kind==='PCM'?h.rate+' Hz · End exclusive'+(h.bytes?'':' · Incomplete ROM data'):
        (h.once?'One-shot':'Repeat')+' · Envelope speed '+h.speed+' · Stereo preview up to 2 s'),
    draw(canvas,h){
      const pcm=h?.bytes && Int16Array.from(h.bytes,v=>((v<<24)>>24)*256);
      drawInstrumentWave(canvas,{pcm});
    },
    canPreview:h=>Boolean(h.bytes && (h.kind==='PCM' || h.envelope)),
    audition:x1010InstrumentWav,wav:x1010InstrumentWav,
    wavName:(h,i)=>'x1-010-'+(index+1)+'-'+(i+1)+'-'+h.kind+'.wav',
  });
}

// Keep this song-wide list independent from the selected channel and transport.
export function mountX1010PcmList(root,buffer,index){
  const label=document.createElement('label'),toggle=document.createElement('input');
  toggle.type='checkbox';label.append(toggle,' Show all PCM waveforms');
  const panel=document.createElement('section'),heading=document.createElement('h4');
  heading.textContent='X1-010 PCM · Used';
  const status=document.createElement('p'),grid=document.createElement('div');
  status.setAttribute('role','status');grid.className='x1010-pcm-list';
  panel.hidden=true;panel.append(heading,status,grid);root.append(label,panel);

  let scan,timer,count=0,finished=false;
  function appendSample(item){
    const card=document.createElement('figure'),caption=document.createElement('figcaption');
    caption.textContent='PCM '+(count+1)+' · '+hex(item.start)+'–'+hex(item.end)+
      ' · First use CH'+(item.channel+1);
    card.append(caption);
    if(item.bytes){
      const plot=document.createElement('canvas');
      plot.width=240;plot.height=40;plot.setAttribute('aria-label',caption.textContent);
      drawX1010Wave(plot,item.bytes);card.append(plot);
    }else card.append('Incomplete ROM data');
    grid.append(card);
  }
  function read(){
    if(!toggle.checked || !root.isConnected)return;
    try{
      const done=scan.step();
      // Limit plot creation per turn, including when opening a long track.
      const end=Math.min(scan.items.length,count+4);
      for(;count<end;count++)appendSample(scan.items[count]);
      finished=done && count===scan.items.length;
      if(finished){
        status.textContent=count ? '' : 'No PCM samples used in this track.';
        scan=null;
      }else timer=setTimeout(read,0);
    }catch(error){finished=true;scan=null;status.textContent=error.message;}
  }
  toggle.onchange=()=>{
    clearTimeout(timer);panel.hidden=!toggle.checked;
    if(!toggle.checked || finished)return;
    scan??=scanX1010Instruments(buffer,index,{pcmOnly:true});
    status.textContent='Reading PCM samples…';timer=setTimeout(read,0);
  };
}
