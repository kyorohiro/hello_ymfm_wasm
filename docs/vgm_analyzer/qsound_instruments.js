// SPDX-License-Identifier: BSD-3-Clause
import {createQSoundCursor,decodeQSoundHit,pcmAuditionRange} from './qsound_monitor.js';
import {encodeStereoWav} from './vgm_wav.js';

// Observe complete PCM settings only after all writes at the same VGM tick.
// A new ROM revision may replace the bytes at a previously used address.
export function scanQSoundInstruments(bytes){
  const items=[],byRange=new Map();
  function remember(item,rom,origin,frames){
    const key=[item.kind,item.bank,item.start,item.end,item.loop].join(',');
    const previous=byRange.get(key)??[];
    const base=item.bank*65536;
    for(const entry of previous){
      if(entry.rom===rom)return false;
      let equal=true;
      for(let i=0;i<frames;i++){
        const address=base+((origin+i)&65535);
        if(rom[address]!==entry.rom[address]){equal=false;break;}
      }
      if(equal)return false;
    }
    previous.push({rom});byRange.set(key,previous);items.push(item);return true;
  }
  const cursor=createQSoundCursor(bytes,{
    pcm(time){
      let retained=false;
      cursor.chip.voices.forEach((v,ch)=>{
        if(!v.volume || !v.rate || cursor.chip.lastWrites[ch*8+5]<0)return;
        const start=v.address&65535,end=v.end&65535,loop=v.loop&65535;
        const range=pcmAuditionRange(cursor,ch);
        if(range && remember({kind:'PCM',bank:v.bank,start,end,loop,time,rate:v.rate,range},
          cursor.chip.rom,(end-range.frames)&65535,range.frames))retained=true;
      });
      return retained;
    },
    adpcm(hit){
      if(!hit.volume || hit.start===hit.end)return;
      remember({kind:'ADPCM',bank:hit.bank,start:hit.start,end:hit.end,time:hit.time,hit},
        hit.rom,hit.start,(hit.end-hit.start)&65535);
    },
  });
  return {items,step:()=>cursor.seek(Infinity,false,4096)};
}

export function instrumentWav(item){
  if(item.kind==='ADPCM'){
    const wave=decodeQSoundHit(item.hit);
    return wave && encodeStereoWav(wave.pcm,wave.pcm,Math.round(item.hit.rate));
  }
  const r=item.range,hz=44100,step=r.samplesPerSecond/hz;
  const length=r.repeat?hz:Math.min(10*hz,Math.ceil((r.frames-r.offset)/step));
  const pcm=new Float32Array(length);
  for(let i=0;i<length;i++){
    let pos=r.offset+Math.floor(i*step);
    if(pos>=r.frames)pos=r.frames-r.repeat+(pos-r.frames)%r.repeat;
    pcm[i]=r.sampleAt(pos)*0.35;
  }
  return encodeStereoWav(pcm,pcm,hz);
}

export function mountQSoundInstruments(root,jump){
  root.innerHTML='<label>Instrument <select></select></label> <button type="button">Audition</button> <button type="button">Go to first use</button><p role="status"></p><audio controls hidden></audio>';
  const select=root.querySelector('select'),[play,go]=root.querySelectorAll('button');
  const audio=root.querySelector('audio'),status=root.querySelector('p');
  let scan=null,done=false,timer,url=null,token=0;
  function stop(){
    token++;
    if(url){audio.pause();audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url);url=null;}
    audio.hidden=true;
  }
  function reset(){
    clearTimeout(timer);stop();scan=null;done=false;root.hidden=true;
    select.replaceChildren();select.disabled=play.disabled=go.disabled=true;status.textContent='';
  }
  function read(){
    try{
      done=scan.step();
      if(!done){timer=setTimeout(read,0);return;}
      const hex=n=>n.toString(16).padStart(4,'0').toUpperCase();
      for(const [i,item] of scan.items.entries()){
        const seconds=(item.time/44100).toFixed(3);
        const settings=item.kind==='PCM'?' · Rate '+item.rate+' · Loop '+item.loop:'';
        select.add(new Option(item.kind+' · Bank '+hex(item.bank)+' · '+hex(item.start)+'–'+hex(item.end)+settings+' · '+seconds+' s',i));
      }
      select.disabled=play.disabled=go.disabled=!scan.items.length;
      status.textContent=scan.items.length?'':'No instruments found.';
    }catch(error){done=true;status.textContent=error.message;}
  }
  select.onchange=()=>{stop();status.textContent='';};
  play.onclick=async()=>{
    stop();const id=token;
    try{
      const wav=instrumentWav(scan.items[select.selectedIndex]);
      if(!wav){status.textContent='Incomplete ROM data';return;}
      url=URL.createObjectURL(new Blob([wav],{type:'audio/wav'}));
      audio.src=url;audio.hidden=false;await audio.play();
    }catch(error){if(id===token)status.textContent=error.message;}
  };
  go.onclick=()=>{stop();jump(scan.items[select.selectedIndex].time);};
  reset();
  return {reset,show(visible,bytes){
    clearTimeout(timer);root.hidden=!visible;
    if(!visible){stop();return;}
    if(!scan){scan=scanQSoundInstruments(bytes);status.textContent='Reading QSound instruments…';}
    if(!done)timer=setTimeout(read,0);
  }};
}
