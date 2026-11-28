// SPDX-License-Identifier: BSD-3-Clause
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {drawWave} from '../synth-cps1/sample-view.js';
import {encodeStereoWav} from './vgm_wav.js';
import {QSoundPcm,QSOUND_PCM_RATE,advanceAdpcm} from '../js/qsoundpcm.js';
import {drawSampleWave,drawLoopRegion} from '../synth-cps2/bank-wave.js';

// Replay timestamped register and ROM writes at the audible head. Without
// rendering frames, voice.address retains the last programmed Start register.
export function createQSoundCursor(bytes){
  const parser=new Ym2612VGM(bytes,{logger:null});
  const chip=new QSoundPcm(new Uint8Array(),44100);
  let next=0,loopStart=-1,revision=0;
  const hits=Array(3).fill(null);
  const rate=QSOUND_PCM_RATE*parser.header.qsoundClock/4_000_000/3;
  let ranges=[],shared=false;
  return {chip,hits,get revision(){return revision;},
    seek(target,looping){
      for(let count=0;next<=target;count++){
        if(parser.ended){
          if(!looping || loopStart<0 || next<=loopStart)break;
          parser.position=parser.header.loopOffset;parser.ended=false;
        }
        if(count>=32768)return false;
        if(parser.hasLoop() && parser.position===parser.header.loopOffset)loopStart=next;
        const e=parser.step();
        if(e.type==='wait')next+=e.samples;
        else if(e.type==='qsound-write'){
          chip.writeRegister(e.register,e.value);
          const index=e.register-0xd6;
          if(index>=0 && index<3 && e.value){
            const {bank,start,end,volume}=chip.adpcm[index];
            hits[index]={bank,start,end,volume,rom:chip.rom,ranges,rate,time:next};
            shared=true;
          }
        }
        else if(e.type==='qsound-rom-data'){
          if(chip.rom.length!==e.memorySize){chip.rom=new Uint8Array(e.memorySize);ranges=[];}
          else if(shared)chip.rom=chip.rom.slice();
          shared=false;
          // Keep old trigger snapshots valid when a later block replaces bytes.
          const merged=[];
          for(const range of [...ranges,[e.offset,e.offset+e.data.length]].sort((a,b)=>a[0]-b[0])){
            const last=merged.at(-1);
            if(last && last[1]>=range[0])last[1]=Math.max(last[1],range[1]);
            else merged.push([...range]);
          }
          ranges=merged;
          chip.rom.set(e.data,e.offset);revision++;
        }
      }
      return true;
    }};
}

export function decodeQSoundHit(hit,columns=768){
  const {bank,start,end,rom,ranges,volume}=hit,base=bank*65536;
  const length=(end-start)&65535;
  if(!length)return null;
  const first=Math.min(length,65536-start);
  const spans=[[base+start,first]];
  if(first<length)spans.push([base,length-first]);
  if(spans.some(([at,size])=>!ranges.some(([lo,hi])=>lo<=at && at+size<=hi)))return null;
  const voice={bank,start,end,volume,trigger:true};
  const pcm=new Float32Array(length*2);
  const min=new Float32Array(Math.min(columns,pcm.length)),max=new Float32Array(min.length);
  for(let i=0;i<pcm.length;i++){
    advanceAdpcm(voice,rom,i%2);
    const value=pcm[i]=voice.output/32768,bin=Math.floor(i*min.length/pcm.length);
    min[bin]=Math.min(min[bin],value);max[bin]=Math.max(max[bin],value);
  }
  return {pcm,min,max};
}

export function mountQSoundMonitor(root){
  root.innerHTML='<div class="fm-channels" role="group" aria-label="QSound voice type"><button type="button" aria-pressed="true">PCM</button><button type="button" aria-pressed="false">ADPCM</button></div><div class="fm-channels" role="group" aria-label="QSound PCM channel"></div><p></p><canvas width="768" height="112" style="width:100%;max-width:48rem;background:#102c43" aria-label="Selected PCM range with loop region" hidden></canvas><audio controls aria-label="Audition last ADPCM hit" hidden></audio>';
  const [modes,group]=root.querySelectorAll('div'),caption=root.querySelector('p'),canvas=root.querySelector('canvas');
  let buffer,cursor,position=0,loop=false,selected=0,previous='',failure=false;
  const audio=root.querySelector('audio');
  let adpcm=false,voice=0,playing=false,url=null;
  function clearAudio(){
    if(!url)return;
    audio.pause();audio.removeAttribute('src');audio.load();audio.hidden=true;
    URL.revokeObjectURL(url);url=null;
  }
  function selectMode(value){
    adpcm=value;previous='';clearAudio();
    modes.children[0].setAttribute('aria-pressed',String(!adpcm));
    modes.children[1].setAttribute('aria-pressed',String(adpcm));
    group.setAttribute('aria-label',adpcm?'QSound ADPCM voice':'QSound PCM channel');
    group.replaceChildren();
    for(let i=0;i<(adpcm?3:16);i++){
      const button=document.createElement('button');
      button.type='button';button.textContent=(adpcm?'Voice ':'CH')+(i+1);
      button.onclick=()=>{if(adpcm)voice=i;else selected=i;render(position,loop,playing);};
      group.append(button);
    }
  }
  Array.from(modes.children).forEach((button,i)=>{
    button.onclick=()=>{selectMode(i===1);render(position,loop,playing);};
  });
  selectMode(false);
  const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(4,'0');
  function render(target,looping,active=false){
    playing=active;
    if(!buffer || failure)return;
    try{
      if(!cursor || target<position){cursor=createQSoundCursor(buffer);previous='';}
      position=target;loop=looping;
      Array.from(group.children).forEach((button,i)=>{
        const pressed=String(i===(adpcm?voice:selected));
        if(button.getAttribute('aria-pressed')!==pressed)button.setAttribute('aria-pressed',pressed);
      });
      if(!cursor.seek(target,loop)){
        clearAudio();caption.textContent='Reading QSound commands…';canvas.hidden=true;previous='';return;
      }
      if(adpcm){
        const hit=cursor.hits[voice];
        const key=['adpcm',voice,hit?.time,active].join(',');
        if(previous===key)return;
        previous=key;clearAudio();canvas.hidden=true;
        if(!hit){caption.textContent='No hit triggered on Voice '+(voice+1)+'.';return;}
        caption.textContent='Bank '+hex(hit.bank)+' · Start '+hex(hit.start)+' · End '+hex(hit.end)+' (exclusive)';
        if(active){caption.textContent+=' · Pause to audition';return;}
        const wave=decodeQSoundHit(hit,canvas.width);
        if(!wave){caption.textContent+=hit.start===hit.end?' · Empty range':' · Incomplete ROM data';return;}
        canvas.hidden=false;
        canvas.setAttribute('aria-label','Last ADPCM hit waveform');
        drawWave(canvas,wave.min,wave.max);
        url=URL.createObjectURL(new Blob([encodeStereoWav(wave.pcm,wave.pcm,Math.round(hit.rate))],{type:'audio/wav'}));
        audio.src=url;audio.hidden=false;
        return;
      }
      const {chip}=cursor,v=chip.voices[selected];
      const start=v.address&65535,end=v.end&65535,length=(end-start)&65535,repeat=v.loop&65535;
      const configured=chip.lastWrites[selected*8+5]>=0;
      const key=[selected,configured,v.bank,start,end,repeat,v.rate,cursor.revision].join(',');
      if(key===previous)return;
      previous=key;canvas.hidden=true;
      if(!configured){caption.textContent='No PCM range configured on CH'+(selected+1)+'.';return;}
      const base=v.bank*65536,first=Math.min(length,65536-start);
      caption.textContent='Bank '+hex(v.bank)+' · Start '+hex(start)+' · End '+hex(end)+' (exclusive) · Loop '+(repeat?hex((end-repeat)&65535)+' ('+repeat+' bytes)':'off')+' · Rate '+v.rate;
      if(!length)return;
      if(base+start+first>chip.rom.length || base+length-first>chip.rom.length){
        caption.textContent+=' · Range outside loaded ROM';return;
      }
      let pcm=chip.rom.subarray(base+start,base+start+first);
      if(first<length){
        const wrapped=new Uint8Array(length);wrapped.set(pcm);wrapped.set(chip.rom.subarray(base,base+length-first),first);pcm=wrapped;
      }
      canvas.hidden=false;
      drawSampleWave(canvas,{kind:'PCM',pcm,length});
      canvas.setAttribute('aria-label','Selected PCM range with loop region');
      drawLoopRegion(canvas,start,length,end,repeat);
    }catch(error){failure=true;caption.textContent=error.message;canvas.hidden=true;}
  }
  return {render,hide(){if(!audio.paused)audio.pause();},load(bytes){
    if(buffer===bytes)return;
    clearAudio();voice=0;playing=false;selectMode(false);buffer=bytes;cursor=null;previous='';selected=position=0;failure=false;loop=false;canvas.hidden=true;caption.textContent='';
  }};
}
