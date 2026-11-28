import {mountSampleInstruments,saveFile} from './sample_instruments.js';
// SPDX-License-Identifier: BSD-3-Clause
import {createQSoundCursor,decodeQSoundHit,pcmAuditionRange} from './qsound_monitor.js';
import {createStoredZipBytes} from './stored_zip.js';
import {encodeStereoWav,encodeMonoSampleWav} from './vgm_wav.js';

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
        if(range && remember({kind:'PCM',bank:v.bank,start,end,loop,time,rate:v.rate,sourceRate:cursor.pcmTickRate,range},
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

// Export the preset's [Start, End) source material at the chip's native rate.
export function downloadInstrumentWav(item){
  let length,hz,sampleAt;
  if(item.kind==='ADPCM'){
    const wave=decodeQSoundHit({...item.hit,volume:0x7fff});
    if(!wave)return null;
    length=wave.pcm.length;hz=Math.round(item.hit.rate);sampleAt=i=>wave.pcm[i];
  }else{
    const range=item.range;
    length=range.frames-range.offset;hz=Math.round(item.sourceRate);
    sampleAt=i=>range.sampleAt(range.offset+i);
  }
  return encodeMonoSampleWav(length,hz,sampleAt);}

const hex=n=>n.toString(16).padStart(4,'0');

function wavName(item,index){
  return 'qsound-'+item.kind.toLowerCase()+'-'+(index+1)+'-bank'+hex(item.bank)+'-'+hex(item.start)+'-'+hex(item.end)+'.wav';
}

export function instrumentBankZip(items,bank){
  const files=[],samples=[],variants=new Map();
  for(const [index,item] of items.entries()){
    if(item.bank!==bank)continue;
    const {kind,start,end}=item;
    const key=[kind,start,end].join(',');
    const wav=downloadInstrumentWav(item);
    if(!wav)throw new Error('Incomplete ROM data for '+wavName(item,index));
    const previous=variants.get(key)??[];
    if(previous.some(data=>data.length===wav.length && data.every((byte,i)=>byte===wav[i])))continue;
    previous.push(wav);variants.set(key,previous);
    const name=wavName(item,index);
    files.push({name,data:wav});
    samples.push({file:name,kind,bank,start,endExclusive:end});
  }
  files.push({name:'manifest.json',data:new TextEncoder().encode(JSON.stringify({samples},null,2)+'\n')});
  return createStoredZipBytes(files);
}

export function mountQSoundInstruments(root,jump){
  return mountSampleInstruments(root,jump,{
    name:'QSound',scan:scanQSoundInstruments,audition:instrumentWav,wav:downloadInstrumentWav,wavName,
    label:item=>{
      const settings=item.kind==='PCM'?' · Rate '+item.rate+' · Loop '+item.loop:'';
      return item.kind+' · Bank '+hex(item.bank)+' · '+hex(item.start)+'–'+hex(item.end)+settings;
    },
    downloads:[{label:'Download bank ZIP',
    save:(items,item)=>saveFile(instrumentBankZip(items,item.bank),'qsound-bank'+hex(item.bank)+'.zip','application/zip')}],
  });
}
