// SPDX-License-Identifier: BSD-3-Clause
import {Ym2612VGM} from '../js/ym2612vgm.js';
import {createHuc6280VgmRegisterState} from '../synth-huc6280/song_state.js';
import {createHuc6280Monitor,applyHuc6280Write,describeHuc6280Notes} from './huc6280_notes.js';
import {mountSampleInstruments} from './sample_instruments.js';
import {drawInstrumentWave} from './pcm_instrument_samples.js';
import {encodeMonoSampleWav} from './vgm_wav.js';

export function scanHuc6280Waves(buffer){
  const parser=new Ym2612VGM(buffer,{logger:null});
  const clock=parser.header.huc6280Clock;
  if(!clock || (clock & 0xc0000000))throw Error('Wave inspection requires a single HuC6280.');
  const ram=createHuc6280VgmRegisterState(clock), monitor=createHuc6280Monitor();
  const items=[], byWave=new Map();
  let time=0,dirty=true,remaining=0;
  function writeRegister(register,value){
    register &= 15;
    if(register>9)return;
    // DDA bytes only change the output latch. Neither it nor pitch writes
    // affect which wave table can be heard in the following interval.
    if(register===6 && (monitor.channels[monitor.selected].control&64))return;
    ram.write(register,value,time);
    applyHuc6280Write(monitor,register,value);
    if(![0,2,3,8].includes(register))dirty=true;
  }
  const targets={huc6280:{writeRegister,writeStream(port,register,value){
    const previous=monitor.selected;
    if(port!==255)writeRegister(register>>>4,port);
    writeRegister(register&15,value);
    if(port!==255)writeRegister(register>>>4,previous);
  }}};
  function advance(frames){
    if(dirty){
      dirty=false;
      const state=ram.snapshot(time);
      describeHuc6280Notes(monitor,clock).forEach((voice,channel)=>{
        if(!voice.keyOn)return;
        const wave=state.waveforms[channel];
        if(wave.includes(null)||wave.every(v=>v===wave[0]))return;
        const key=wave.join(',');
        let item=byWave.get(key);
        if(!item){
          if(items.length>=4096)throw Error('HuC6280 scan exceeded 4096 waveforms.');
          item={number:items.length+1,time,channel,channels:new Set(),pcm:Int16Array.from(wave,v=>(v-16)*2048)};
          byWave.set(key,item);items.push(item);
        }
        item.channels.add(channel);
      });
    }
    time+=frames;
    ram.advance(frames,time);
  }
  return {items,step(){
    const deadline=performance.now()+6;
    do {
      if(remaining){
        const count=Math.min(remaining,512);
        parser.consumeWait(targets,count,advance);remaining-=count;
      }else{
        const event=parser.playStep(targets);
        if(event.type==='end')return true;
        if(event.type==='wait')remaining=event.samples;
      }
    }while(performance.now()<deadline);
    return false;
  }};
}

export function mountHuc6280Instruments(root,jump){
  // A fixed pitch makes the short tables comparable across channels and songs.
  const previewRate=32768, frameCount=32, step=4; // 256 Hz
  const wav=item=>encodeMonoSampleWav(previewRate,previewRate,
    i=>item.pcm[Math.floor(i/step)%frameCount]/32768);
  return mountSampleInstruments(root,jump,{name:'HuC6280 wave',scan:scanHuc6280Waves,downloads:[],
    label:item=>'Wave '+item.number+' · first CH'+(item.channel+1),
    notice:item=>'Used on '+[...item.channels].sort().map(ch=>'CH'+(ch+1)).join(', ')+' · Preview at 256 Hz',
    draw:drawInstrumentWave,audition:wav,wav,wavName:(_,i)=>'huc6280-wave-'+(i+1)+'-256hz.wav'});
}
