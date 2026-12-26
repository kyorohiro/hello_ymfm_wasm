// SPDX-License-Identifier: BSD-3-Clause
import {createPulseUpdates,pulsePeriod,pulsePhase} from './timing.js';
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
      if(!Number.isInteger(key)||key<36||key>120)throw RangeError('Choose MIDI 36–120');
      if(!volume.bytes[0]||volume.bytes.length<2)throw Error('Expected an initial volume pair');
      const index=key-36;
      const period=pulsePeriod(Math.floor(index/12),index%12);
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
