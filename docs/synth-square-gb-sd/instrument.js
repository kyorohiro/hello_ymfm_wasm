// SPDX-License-Identifier: BSD-3-Clause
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
