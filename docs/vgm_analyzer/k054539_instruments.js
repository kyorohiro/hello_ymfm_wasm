// SPDX-License-Identifier: BSD-3-Clause
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {createK054539Playback} from './k054539_playback.js';
import {drawInstrumentWave,instrumentWav} from './pcm_instrument_samples.js';
import {mountSampleInstruments,mountUsedPcmList} from './sample_instruments.js';

const formats=['8-bit PCM','16-bit PCM','4-bit DPCM'];
const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(6,'0');
const byteAddress=(pos,packed)=>(packed ? pos>>1 : pos)&0xffffff;

export function scanK054539Instruments(buffer,index=0,onCapture){
  const parser=new Ym2612VGM(buffer,{logger:null});
  const header=parser.header,core=createK054539Playback(header.k054539Clock&0x3fffffff,header.k054539Flags);
  const {regs,read24,preview}=core.inspection;
  const items=[],seen=new Set(),versions=new Map();
  let supplied=new Uint8Array(),mask=0,time=0,frame=0,stored=0,generation=0;

  function* capture(channel){
    const mode=regs[0x200+channel*2],format=mode&12,packed=format===8;
    if(format===12)return;
    const start=read24(channel*32+12),direction=mode&32?-1:1;
    const key=[start,format,direction].join('/');
    if(seen.has(key))return;
    seen.add(key);
    const step=direction*(format===4?2:1),period=(mask+1)*(packed?2:1);
    let pos=start*(packed?2:1),count=0,marker=null,reason='End marker not found';
    const first=byteAddress(pos+step,packed);
    // A repeated ROM address with the same nibble/word phase cannot reveal a new marker.
    const limit=Math.ceil(period/Math.abs(step));
    while(count<limit){
      pos+=step;
      const address=byteAddress(pos,packed);
      if(!supplied[address&mask] || (format===4 && !supplied[(address+1)&mask])){
        reason='Incomplete ROM data';break;
      }
      const tag=supplied[address&mask];
      const ended=packed ? tag===4 : format===4 ? tag===2 && supplied[(address+1)&mask]===3 : tag===3;
      if(ended){marker=address;break;}
      count++;
      if(count%8192===0)yield;
    }
    let pcm=null,last=null;
    if(marker!==null){
      if(count*2>64*1024*1024)throw Error('K054539 sample exceeds the decoded storage limit.');
      // preview is the same decoder used by SoundChip, including nibble phase
      // and predictor saturation. The preceding scan verified every ROM byte.
      pcm=Int16Array.from(preview(start,mode,count));
      if(count){
        last=byteAddress(start*(packed?2:1)+count*step,packed);
      }
      reason=count?'':'Empty sample';
    }
    const previous=versions.get(key)??[];
    const existing=previous.find(h=>h.reason===reason && h.marker===marker && (pcm ? h.pcm?.length===count && pcm.every((v,i)=>v===h.pcm[i]) : !h.pcm));
    if(existing){onCapture?.(existing,generation);return;}
    stored+=pcm?.byteLength??0;
    if(stored>64*1024*1024 || items.length>=16384)throw Error('K054539 instrument scan exceeded the sample storage limit.');
    const item={channel,start,first,last,marker,format,direction,reason,time,pcm,rate:Math.round(core.sampleRate())};
    items.push(item);previous.push(item);versions.set(key,previous);onCapture?.(item,generation);
  }

  function* scan(){
    while(!parser.ended){
      const event=parser.step();
      if(event.type==='wait')time+=event.samples;
      if(event.chipIndex===index && (event.type==='k054539-write'||event.type==='k054539-rom-data')){
        const until=Math.floor(time*core.sampleRate()/44100);
        // Unlatched key-ons can reuse a position advanced by the preceding note.
        while(frame<until && regs[0x22c] && (regs[0x22f]&1)){
          const frames=Math.min(until-frame,2048);
          core.inspection.advance(frames);frame+=frames;yield;
        }
        frame=until;
        if(event.type==='k054539-rom-data'){
          core.k054539Target.loadSampleMemory(event.data,event.offset,event.memorySize);
          if(supplied.length!==event.memorySize)supplied=new Uint8Array(event.memorySize);
          // Zero denotes a hole. Three other tags identify possible marker bytes.
          for(let i=0;i<event.data.length;i++){
            const value=event.data[i];
            supplied[event.offset+i]=value===0?2:value===0x80?3:value===0x88?4:1;
            if(i%65536===65535)yield;
          }
          mask=2**Math.ceil(Math.log2(Math.max(1,supplied.length)))-1;
          seen.clear();generation++;
        }else{
          core.k054539Target.writeRegister(event.register,event.value);
          if(event.register===0x214 && !(regs[0x22f]&128)){
            for(let ch=0;ch<8;ch++)if(event.value&(1<<ch))yield* capture(ch);
          }
        }
      }
      yield;
    }
  }
  const iterator=scan();
  return {items,step(){
    const deadline=performance.now()+8;
    do {if(iterator.next().done)return true;}while(performance.now()<deadline);
    return false;
  }};
}

export function mountK054539Instruments(root,jump,index){
  return mountSampleInstruments(root,jump,{
    name:'K054539',scan:bytes=>scanK054539Instruments(bytes,index),downloads:[],
    label:h=>formats[h.format>>2]+' · Start '+hex(h.start)+' · '+(h.direction===1?'Forward':'Reverse'),
    notice:h=>'First use CH'+(h.channel+1)+' · '+(h.reason || ('ROM '+hex(h.direction===1?h.first:h.last)+'–'+hex(((h.direction===1?h.last:h.first)+(h.format===4?1:0))&0xffffff)+' · Marker '+hex(h.marker)+' · '+h.pcm.length+' samples · 1× at '+h.rate+' Hz')),
    draw:(canvas,h)=>drawInstrumentWave(canvas,h?.pcm?.length?h:null),canPreview:h=>Boolean(h.pcm?.length),
    audition:instrumentWav,wav:instrumentWav,
    wavName:h=>'k054539-'+(index+1)+'-'+hex(h.start)+'-'+['pcm8','pcm16','dpcm4'][h.format>>2]+'-'+(h.direction===1?'forward':'reverse')+'.wav',
  });
}

const directionLabel=item=>item.direction===1?'▶ Forward':'◀ Reverse';
const voiceKey=(generation,start,format,direction)=>[generation,start,format,direction].join('/');

export function scanK054539Gallery(buffer,index){
  const items=[],byRange=new Map(),byInstrument=new Map(),byVoice=new Map();
  const scan=scanK054539Instruments(buffer,index,(item,generation)=>{
    const low=item.direction===1?item.first:item.last,high=item.direction===1?item.last:item.first;
    const key=voiceKey(generation,item.start,item.format,item.direction);
    // A shared range in the same ROM generation can be auditioned from either
    // end. Keep the chip's separate DPCM decodes (nibble order and predictor).
    const rangeKey=item.reason?key:[generation,item.format,low,high].join(':');
    let card=byInstrument.get(item)??byRange.get(rangeKey);
    if(!card){
      card={low,high,variants:[],reason:item.reason};items.push(card);
    }
    if(!byInstrument.has(item))card.variants.push(item);
    byInstrument.set(item,card);byRange.set(rangeKey,card);byVoice.set(key,card);
    if(byVoice.size>65536)throw Error('K054539 instrument list exceeded the ROM revision limit.');
  });
  // Finish collecting both directions before creating their audition controls.
  return {items:[],byVoice,step(){if(!scan.step())return false;this.items=items;return true;}};
}

export function mountK054539PcmList(root,buffer,index){
  const cards=new Map();
  let scan,panel,active=new Set();
  const dispose=mountUsedPcmList(root,{
    name:'K054539',className:'k054539-pcm-list',
    scan:()=>scan=scanK054539Gallery(buffer,index),
    setupPanel(container){panel=container;},
    label:card=>formats[card.variants[0].format>>2]+' · '+(card.reason?'Start '+hex(card.variants[0].start):
      hex(card.low)+'–'+hex((card.high+(card.variants[0].format===4?1:0))&0xffffff)),
    problem:card=>card.reason,variants:card=>card.variants,variantLabel:directionLabel,
    onCard(figure,card){
      const state=document.createElement('small');state.textContent='Idle';
      figure.append(state);cards.set(card,{figure,state});
    },
    audition:instrumentWav,draw:drawInstrumentWave,
  });
  function update(cursor,mutes){
    if(!panel || panel.hidden || !scan)return;
    const playing=new Map();
    if(cursor){
      const {regs}=cursor.state;
      for(let ch=0;ch<8;ch++){
        if(!(regs[0x22f]&1) || !(regs[0x22c]&(1<<ch)))continue;
        const mode=regs[0x200+ch*2],direction=mode&32?-1:1;
        const card=cards.get(scan.byVoice.get(voiceKey(cursor.startGenerations[ch],cursor.starts[ch],mode&12,direction)));
        if(!card)continue;
        const voices=playing.get(card)??[];
        voices.push('CH'+(ch+1)+(direction===1?' ▶':' ◀')+' · Pan '+'0x'+regs[ch*32+5].toString(16).toUpperCase()+(mutes?.[ch]?' · Muted':''));
        playing.set(card,voices);
      }
    }
    for(const card of active)if(!playing.has(card)){card.figure.classList.remove('is-playing');card.state.textContent='Idle';}
    for(const [card,voices] of playing){
      card.figure.classList.add('is-playing');
      const text=voices.join(' ｜ ');if(card.state.textContent!==text)card.state.textContent=text;
    }
    active=new Set(playing.keys());
  }
  return {dispose,update};
}
