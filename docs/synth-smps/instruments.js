// SPDX-License-Identifier: BSD-3-Clause
import {noteToHz} from '../js/soundchip_pitch.js';
import {readVoice} from './fm.js';
import {liveTrack} from './keyboard.js';

function integer(name,n,min,max) {
  if(!Number.isInteger(n)||n<min||n>max) throw RangeError(name+' must be '+min+'–'+max);
  return n;
}

function assignment(bank,value) {
  if(typeof value!=='string') return integer(bank+' ID',value,0,255);
  const match=/^\/?(?:tables\/)?(fm|psg|dac)\/([\da-f]{2})\.hex$/i.exec(value);
  if(match?.[1]!==bank) throw Error('Expected '+bank+'/NN.hex');
  return parseInt(match[2],16);
}

export function instruments(song,write,writePSG) {
  const tracks=[];
  function section(bank,count) {
    const fm=bank==='fm';
    const slots=Array.from({length:count},(_,ch)=>{
      const config={id:0,volume:fm?0:7,mod:null};
      const track=liveTrack(song,bank,()=>config,fm?write:writePSG,ch);
      tracks.push(track);
      return {config,track};
    });
    function slot(ch) {
      if(!count) throw Error('No '+bank+' bank in this project.');
      return slots[integer(bank+' channel',ch,0,count-1)];
    }
    function check(id) {
      if(fm) readVoice(song,id);
      else if(id && !song.psg.envelopes[id]?.length) throw Error('Missing or empty PSG envelope '+id);
    }
    return {
      setInstrument(ch,file,{attenuation=fm?0:7,mod=null}={}) {
        const {config}=slot(ch),id=assignment(bank,file);
        check(id);
        const volume=integer('attenuation',attenuation,0,fm?127:15);
        const data=mod===null?null:[
          integer('delay',mod.delay,0,255),integer('speed',mod.speed,1,255),
          integer('delta',mod.delta,-128,127),integer('steps',mod.steps,1,255)
        ];
        Object.assign(config,{id,volume,mod:data});
      },
      noteOn(ch,note) {
        const {config,track}=slot(ch);
        check(config.id);
        // Match the written octave in Source, before any track transposition.
        const index=Math.round(57+12*Math.log2(noteToHz(note)/440));
        integer('SMPS pitch index',index,0,94);
        if(!fm && (song.psg.periods[index]==null || song.psg.periods[index]&0x8000))
          throw RangeError('Unavailable PSG pitch '+note);
        track.play(129+index);
      },
      noteOff(ch){ slot(ch).track.play(null); }
    };
  }
  const drum=song.dac && liveTrack(song,'dac',null,write);
  const client={
    fm:section('fm',drum?5:6),
    psg:section('psg',song.psg?3:0),
    dac:{play(file) {
      if(!drum) throw Error('No DAC bank in this project.');
      drum.play(assignment('dac',file));
    }}
  };
  return {client,render(chip,n,rate) {
    return drum&&!drum.ended?drum.render(chip,n,rate):chip.generateStereoView(n);
  },tick(){ for(const track of tracks) track.tick(); }};
}
