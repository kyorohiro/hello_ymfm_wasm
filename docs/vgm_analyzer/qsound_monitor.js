// SPDX-License-Identifier: BSD-3-Clause
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {drawWave} from '../synth-cps1/sample-view.js';
import {encodeStereoWav} from './vgm_wav.js';
import {QSoundPcm,QSOUND_PCM_RATE,advanceAdpcm} from '../js/qsoundpcm.js';
import {drawSampleWave,drawLoopRegion} from '../synth-cps2/bank-wave.js';

// Replay timestamped register and ROM writes at the audible head. Without
// rendering frames, voice.address retains the last programmed Start register.
export function createQSoundCursor(bytes,observer){
  const parser=new Ym2612VGM(bytes,{logger:null});
  const chip=new QSoundPcm(new Uint8Array(),44100);
  let next=0,loopStart=-1,revision=0;
  const hits=Array(3).fill(null);
  const pcmTickRate=QSOUND_PCM_RATE*parser.header.qsoundClock/4_000_000;
  let ranges=[],shared=false,pcmChanged=false;
  return {chip,hits,pcmTickRate,get romRanges(){return ranges;},get revision(){return revision;},
    seek(target,looping,budget=32768){
      for(let count=0;next<=target;count++){
        if(parser.ended){
          if(!looping || loopStart<0 || next<=loopStart)break;
          parser.position=parser.header.loopOffset;parser.ended=false;
        }
        if(count>=budget)return false;
        if(parser.hasLoop() && parser.position===parser.header.loopOffset)loopStart=next;
        const e=parser.step();
        if(e.type==='wait'){
          if(observer && pcmChanged && e.samples>0){
            if(observer.pcm(next))shared=true;
            pcmChanged=false;
          }
          next+=e.samples;
        }
        else if(e.type==='qsound-write'){
          chip.writeRegister(e.register,e.value);
          if(e.register<0x80)pcmChanged=true;
          const index=e.register-0xd6;
          if(index>=0 && index<3 && e.value){
            const {bank,start,end,volume}=chip.adpcm[index];
            hits[index]={bank,start,end,volume,rom:chip.rom,ranges,rate:pcmTickRate/3,time:next};
            observer?.adpcm(hits[index]);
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
          ranges=merged;pcmChanged=true;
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

// The first pass starts at Start; later passes may loop back before Start.
export function pcmAuditionRange(cursor,channel){
  const {chip,romRanges,pcmTickRate}=cursor,v=chip.voices[channel];
  const start=v.address&65535,end=v.end&65535,length=(end-start)&65535;
  if(!v.rate || !length || !pcmTickRate)return null;
  const repeat=v.loop&65535,frames=Math.max(length,repeat);
  const origin=(end-frames)&65535,base=v.bank*65536,rom=chip.rom;
  const first=Math.min(frames,65536-origin);
  const covered=(at,count)=>!count || romRanges.some(([lo,hi])=>lo<=at && at+count<=hi);
  if(!covered(base+origin,first) || !covered(base,frames-first))return null;
  return {frames,offset:frames-length,repeat,samplesPerSecond:v.rate*pcmTickRate/4096,
    sampleAt:i=>((rom[base+((origin+i)&65535)]<<24)>>24)/128};
}

function drawPcmRange(canvas,rom,bank,start,end,repeat){
  const length=(end-start)&65535,base=bank*65536,first=Math.min(length,65536-start);
  if(!length || base+start+first>rom.length || base+length-first>rom.length)return false;
  let pcm=rom.subarray(base+start,base+start+first);
  if(first<length){
    const wrapped=new Uint8Array(length);
    wrapped.set(pcm);wrapped.set(rom.subarray(base,base+length-first),first);pcm=wrapped;
  }
  drawSampleWave(canvas,{kind:'PCM',pcm,length});
  drawLoopRegion(canvas,start,length,end,repeat);
  return true;
}

export function mountQSoundMonitor(root){
  root.innerHTML='<div class="fm-channels" role="group" aria-label="QSound voice type"><button type="button" aria-pressed="true">PCM</button><button type="button" aria-pressed="false">ADPCM</button></div><div class="fm-channels" role="group" aria-label="QSound PCM channel"></div><p></p><canvas width="768" height="112" style="width:100%;max-width:48rem;background:#102c43" aria-label="Selected PCM range with loop region" hidden></canvas><button type="button" class="pcm-audition" style="touch-action:none" hidden>Hold to audition</button><audio controls aria-label="Audition last ADPCM hit" hidden></audio>';
  const [modes,group]=root.querySelectorAll('div'),caption=root.querySelector('p'),canvas=root.querySelector('canvas');
  let buffer,cursor,position=0,loop=false,selected=0,previous='',failure=false;
  const audio=root.querySelector('audio');
  let adpcm=false,voice=0,playing=false,url=null;
  const hold=root.querySelector('.pcm-audition');
  const toggle=document.createElement('input'),label=document.createElement('label');
  toggle.type='checkbox';label.append(toggle,' Show all waveforms');
  const detail=document.createElement('div');
  detail.append(group,canvas,hold,audio);
  root.append(label,caption,detail);
  const overviews=[{},{}];
  let overview=overviews[0];
  toggle.onchange=()=>{
    stopPcm();clearAudio();previous='';
    overview.enabled=toggle.checked;
    if(toggle.checked && !overview.table){
      const table=document.createElement('table');
      table.className='psg-channels';
      table.setAttribute('aria-label',adpcm?'QSound ADPCM last hits':'QSound PCM channel waveforms');
      const headings=adpcm?['Voice','Last hit','ROM bank','Start','End (exclusive)','Volume']:
        ['Channel','ROM bank','Rate','Pan','Echo send'];
      const header=table.createTHead().insertRow();
      for(const text of headings){
        const th=document.createElement('th');th.scope='col';th.textContent=text;header.append(th);
      }
      const body=table.createTBody();
      overview.rows=Array.from({length:adpcm?3:16},(_,i)=>{
        const row=body.insertRow(),title=document.createElement('th');
        const plot=document.createElement('canvas'),name=(adpcm?'Voice ':'CH')+(i+1);
        plot.width=160;plot.height=32;
        plot.setAttribute('aria-label',name+(adpcm?' last hit waveform':' PCM range with loop region'));
        title.scope='row';title.append(name,plot);row.append(title);
        for(let j=1;j<headings.length;j++)row.insertCell();
        return {row,plot,key:null};
      });
      overview.table=table;
      root.append(table);
    }
    render(position,loop,playing);
  };
  function showHits(){
    overview.rows.forEach((entry,i)=>{
      const hit=cursor.hits[i];
      if(entry.hit===hit)return;
      entry.hit=hit;
      const values=hit?[(hit.time/44100).toFixed(3)+' s',hex(hit.bank),hex(hit.start),hex(hit.end),hit.volume]:
        ['—','—','—','—','—'];
      values.forEach((value,j)=>{entry.row.cells[j+1].textContent=value;});
      const wave=hit && decodeQSoundHit(hit,entry.plot.width);
      entry.plot.hidden=!wave;
      if(wave)drawWave(entry.plot,wave.min,wave.max);
      else if(hit)entry.row.cells[1].append(hit.start===hit.end?' · Empty range':' · Incomplete ROM');
    });
  }
  function showOverview(){
    overview.rows.forEach((entry,i)=>{
      const v=cursor.chip.voices[i],configured=cursor.chip.lastWrites[i*8+5]>=0;
      const data=[hex(v.bank),String(v.rate),hex(v.pan),String(v.echoSend)];
      data.forEach((value,j)=>{
        const cell=entry.row.cells[j+1];
        if(cell.textContent!==value)cell.textContent=value;
      });
      const start=v.address&65535,end=v.end&65535,repeat=v.loop&65535;
      const key=[configured,v.bank,start,end,repeat,cursor.revision].join(',');
      if(key===entry.key)return;
      entry.key=key;
      entry.plot.hidden=!configured || !drawPcmRange(entry.plot,cursor.chip.rom,v.bank,start,end,repeat);
    });
  }
  let context=null,source=null;
  function stopPcm(){
    if(!source)return;
    source.stop();source.disconnect();source=null;
    hold.setAttribute('aria-pressed','false');
  }
  function startPcm(){
    if(source || hold.disabled || hold.hidden || playing || !cursor)return;
    const range=pcmAuditionRange(cursor,selected);
    if(!range)return;
    const Context=window.AudioContext || window.webkitAudioContext;
    try{
      context??=new Context();
      const hz=context.sampleRate,buffer=context.createBuffer(1,range.frames,hz);
      const samples=buffer.getChannelData(0);
      for(let i=0;i<samples.length;i++)samples[i]=range.sampleAt(i)*0.35;
      const node=context.createBufferSource();
      node.buffer=buffer;node.playbackRate.value=range.samplesPerSecond/hz;
      node.loop=range.repeat>0;
      node.loopStart=(range.frames-range.repeat)/hz;node.loopEnd=range.frames/hz;
      node.connect(context.destination);
      node.onended=()=>{
        if(source===node){node.disconnect();source=null;hold.setAttribute('aria-pressed','false');}
      };
      source=node;
      node.start(0,range.offset/hz);hold.setAttribute('aria-pressed','true');
      context.resume().catch(error=>{
        if(source===node){stopPcm();caption.textContent=error.message;}
      });
    }catch(error){stopPcm();caption.textContent=error.message;}
  }
  hold.setAttribute('aria-pressed','false');
  hold.onpointerdown=event=>{
    if(event.button!==0 || !event.isPrimary)return;
    hold.setPointerCapture(event.pointerId);startPcm();
  };
  hold.onpointerup=hold.onpointercancel=hold.onlostpointercapture=hold.onblur=stopPcm;
  hold.onkeydown=event=>{
    if(event.key!==' ' && event.key!=='Enter')return;
    event.preventDefault();if(!event.repeat)startPcm();
  };
  hold.onkeyup=event=>{
    if(event.key===' ' || event.key==='Enter'){event.preventDefault();stopPcm();}
  };
  window.addEventListener('blur',stopPcm);
  function clearAudio(){
    if(!url)return;
    audio.pause();audio.removeAttribute('src');audio.load();audio.hidden=true;
    URL.revokeObjectURL(url);url=null;
  }
  function selectMode(value){
    if(overview.table)overview.table.hidden=true;
    overview=overviews[value?1:0];
    toggle.checked=Boolean(overview.enabled);
    adpcm=value;previous='';clearAudio();stopPcm();hold.hidden=true;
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
    if(active || target!==position)stopPcm();
    playing=active;
    if(!buffer || failure)return;
    try{
      if(!cursor || target<position){cursor=createQSoundCursor(buffer);previous='';overviews[0].rows?.forEach(entry=>entry.key=null);}
      position=target;loop=looping;
      const all=toggle.checked;
      detail.hidden=all;
      if(overview.table)overview.table.hidden=!all;
      caption.hidden=all;
      Array.from(group.children).forEach((button,i)=>{
        const pressed=String(i===(adpcm?voice:selected));
        if(button.getAttribute('aria-pressed')!==pressed)button.setAttribute('aria-pressed',pressed);
      });
      if(!cursor.seek(target,loop)){
        if(overview.table)overview.table.hidden=true;caption.hidden=false;
        clearAudio();hold.hidden=true;caption.textContent='Reading QSound commands…';canvas.hidden=true;previous='';return;
      }
      if(all){if(adpcm)showHits();else showOverview();return;}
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
      const key=[selected,configured,v.bank,start,end,repeat,v.rate,cursor.revision,active].join(',');
      if(key===previous)return;
      previous=key;canvas.hidden=true;stopPcm();hold.hidden=true;
      if(!configured){caption.textContent='No PCM range configured on CH'+(selected+1)+'.';return;}

      caption.textContent='Bank '+hex(v.bank)+' · Start '+hex(start)+' · End '+hex(end)+' (exclusive) · Loop '+(repeat?hex((end-repeat)&65535)+' ('+repeat+' bytes)':'off')+' · Rate '+v.rate;
      if(!v.rate)caption.textContent+=' · Stopped at this position';
      if(!length)return;
      if(!drawPcmRange(canvas,chip.rom,v.bank,start,end,repeat)){
        caption.textContent+=' · Range outside loaded ROM';return;
      }
      canvas.hidden=false;
      canvas.setAttribute('aria-label','Selected PCM range with loop region');
      hold.hidden=active;
      hold.disabled=!pcmAuditionRange(cursor,selected);
      if(!active && v.rate && hold.disabled)caption.textContent+=' · Incomplete ROM data';
    }catch(error){if(overview.table)overview.table.hidden=true;caption.hidden=false;stopPcm();hold.hidden=true;failure=true;caption.textContent=error.message;canvas.hidden=true;}
  }
  return {render,hide(){stopPcm();if(!audio.paused)audio.pause();},load(bytes){
    if(buffer===bytes)return;
    stopPcm();if(context){void context.close();context=null;}
    for(const state of overviews){
      state.table?.remove();state.table=null;state.rows=null;state.enabled=false;
    }
    detail.hidden=caption.hidden=false;
    clearAudio();voice=0;playing=false;selectMode(false);buffer=bytes;cursor=null;previous='';selected=position=0;failure=false;loop=false;canvas.hidden=true;caption.textContent='';
  }};
}
