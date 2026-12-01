// SPDX-License-Identifier: BSD-3-Clause
import {createX1010Cursor,drawX1010Wave,drawLevels} from './x1_010_monitor.js';
import {createX1010Playback} from './x1_010_playback.js';
import {mountSampleInstruments,mountUsedPcmList} from './sample_instruments.js';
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

export function mountX1010PcmList(root,buffer,index){
  const ranges=new Map(), waveRows=new Map();
  let panel,waves,active=new Set(),romVersion;
  const dispose=mountUsedPcmList(root,{
    name:'X1-010',className:'x1010-pcm-list',scan:()=>scanX1010Instruments(buffer,index,{pcmOnly:true}),
    label:(item,i)=>'PCM '+(i+1)+' · '+hex(item.start)+'–'+hex(item.end)+' · First use CH'+(item.channel+1),
    draw:(plot,item)=>drawX1010Wave(plot,item.bytes),audition:x1010InstrumentWav,
    setupPanel(container,grid){
      panel=container;waves=document.createElement('div');waves.className='x1010-live-envelopes';
      grid.after(waves);
    },
    onCard(card,item){
      const state=document.createElement('small');
      state.className='x1010-live-voice';state.textContent='Idle';card.append(state);
      const key=item.start+'/'+item.end;
      const group=ranges.get(key)??{entries:[],resolved:false};
      group.entries.push({card,item,state});group.resolved=false;ranges.set(key,group);
    },
  });

  // ROM uploads can replace a sample at the same addresses. Match its bytes
  // once per revision, not on every display tick or for every channel.
  function pcmEntry(cursor,start,end){
    const group=ranges.get(start+'/'+end);
    if(!group)return null;
    if(!group.resolved){
      const covered=cursor.coverage.ranges.some(([a,b])=>a<=start && end<=b);
      const bytes=covered?cursor.rom.subarray(start,end):null;
      group.current=group.entries.find(entry=>equal(entry.item.bytes,bytes));
      group.resolved=true;
    }
    return group.current;
  }
  function waveRow(ch,cursor,muted){
    let row=waveRows.get(ch);
    if(!row){
      const figure=document.createElement('figure'),label=document.createElement('figcaption');
      const canvas=document.createElement('canvas');canvas.width=160;canvas.height=36;
      canvas.setAttribute('aria-label','CH'+(ch+1)+' stereo envelope');
      figure.append(label,canvas);waves.append(figure);
      row={figure,label,canvas};waveRows.set(ch,row);
    }
    const b=ch*8,ram=cursor.ram,id=ram[b+5],env=ram.subarray(id*128,(id+1)*128);
    const step=(cursor.envPhase[ch]>>>10)&127,level=env[step]??0;
    const text='CH'+(ch+1)+' · Wave '+ram[b+1]+' · Envelope '+id+' · L '+(level>>>4)+' / R '+(level&15)+(muted?' · Muted':'');
    if(row.label.textContent!==text)row.label.textContent=text;
    row.figure.hidden=false;
    if(row.step===step && row.data && equal(row.data,env))return;
    row.step=step;row.data=env.slice();
    drawLevels(row.canvas,env.map(v=>v>>>4),env.map(v=>v&15));
    const ctx=row.canvas.getContext('2d');
    ctx.fillStyle='white';ctx.fillRect(Math.floor(step*row.canvas.width/128),0,1,row.canvas.height);
  }
  function update(cursor,mutes){
    if(panel.hidden)return;
    if(cursor && cursor.romVersion!==romVersion){
      romVersion=cursor.romVersion;
      for(const group of ranges.values())group.resolved=false;
    }
    const playing=new Map(),waveChannels=new Set();
    for(let ch=0;cursor && ch<16;ch++){
      const b=ch*8,ram=cursor.ram;
      if(!(ram[b]&1))continue;
      if(ram[b]&2){waveRow(ch,cursor,mutes[ch]);waveChannels.add(ch);continue;}
      const entry=pcmEntry(cursor,ram[b+4]<<12,(256-ram[b+5])<<12);
      if(!entry)continue;
      const voices=playing.get(entry)??[];
      const level=ram[b+1];
      voices.push('CH'+(ch+1)+' · L '+(level>>>4)+' / R '+(level&15)+(mutes[ch]?' · Muted':''));
      playing.set(entry,voices);
    }
    for(const [ch,row] of waveRows)if(!waveChannels.has(ch))row.figure.hidden=true;
    for(const entry of active)if(!playing.has(entry)){
      entry.card.classList.remove('is-playing');entry.state.textContent='Idle';
    }
    for(const [entry,voices] of playing){
      entry.card.classList.add('is-playing');
      const text=voices.join(' ｜ ');
      if(entry.state.textContent!==text)entry.state.textContent=text;
    }
    active=new Set(playing.keys());
  }
  return {dispose,update};
}
