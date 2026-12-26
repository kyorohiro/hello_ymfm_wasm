// SPDX-License-Identifier: BSD-3-Clause
import {loadWave,wavePitch} from './wave.js';
import {createPulseUpdates,pulsePeriod,pulsePhase,vibratoReader} from './timing.js';
// TETORICA audition helper. This does not execute a Square sequence.
export function pulse(write,{duty=2,volume=8,decay=3}={}){
  for(const [value,max] of [[duty,3],[volume,15],[decay,7]])
    if(!Number.isInteger(value)||value<0||value>max)throw Error('Invalid Pulse settings');
  return {
    noteOn(key){
      if(!Number.isInteger(key)||key<36||key>96)throw Error('Choose MIDI 36–96');
      const code=2048-Math.round(131072/(440*2**((key-69)/12)));
      write(6,duty<<6);write(7,(volume<<4)|decay);
      write(8,code&255);write(9,128|(code>>8));
    },
    noteOff(){write(7,0);}
  };
}

// TETORICA performance controls around the measured pulse table readers.
// One step per host PLAY, starting with PLAY 1 immediately after noteOn.
export function tablePulse(writeRegister,{volume,vibrato,duty=2,channel=2}){
  pulsePhase(channel);
  const write=(reg,value)=>writeRegister(channel===1?reg-5:reg,value);
  if(!Number.isInteger(duty)||duty<0||duty>3)throw RangeError('Invalid duty');
  let update=null;
  return {
    noteOn(key){
      const period=keyPeriod(key);
      if(!volume.bytes[0]||volume.bytes.length<2)throw Error('Expected an initial volume pair');
      update=createPulseUpdates({volume,vibrato,period},channel);
      write(6,duty<<6);
      write(7,volume.bytes[1]);
      write(8,period&255);
      write(9,128|(period>>8));
    },
    step(){
      if(!update)return;
      for(const [reg,value] of update())write(reg,value);
    },
    noteOff(){
      if(!update)return;
      update=null;
      write(7,0);
    }
  };
}

function keyPeriod(key){
  if(!Number.isInteger(key)||key<36||key>120)throw RangeError('Choose MIDI 36–120');
  const index=key-36;
  return pulsePeriod(Math.floor(index/12),index%12);
}

// A new keyboard audition starts with E8, E0 and a note, like Loop trace.
export function tableWave(write,{wave,level=64,vibrato}){
  if(![0,32,64,96].includes(level))throw RangeError('Expected Wave level 00, 20, 40 or 60');
  const pitch=vibratoReader(vibrato);
  let period,call;
  function send(writes){
    for(const [reg,value] of writes)write(reg,value);
  }
  return {
    noteOn(key){
      const code=keyPeriod(key);
      const load=loadWave(wave);
      pitch.restart();
      period=code;
      call=0;
      send(load);
      write(12,level);
      write(12,level);
      send(wavePitch(period));
    },
    step(){
      if(period===undefined||++call%3!==2)return;
      const delta=pitch.step();
      if(delta!==null)send(wavePitch(period,delta));
    },
    noteOff(){
      if(period===undefined)return;
      period=undefined;
      write(12,0);
    }
  };
}
