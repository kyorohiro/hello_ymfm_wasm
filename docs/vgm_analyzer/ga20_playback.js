// SPDX-License-Identifier: BSD-3-Clause
// Behaviour reference: MAME iremga20.cpp (Acho A. Tang, R. Belmont, Valley Bell).
// See docs/issues/ga20-library.md. The second address is not a proven loop point.
export function createGa20Playback(clock){
  if(!Number.isInteger(clock)||clock<=0||clock>32000000)throw RangeError('Invalid GA20 clock');
  let rom=new Uint8Array(),muted=0;
  const slots=Array.from({length:4},()=>({regs:new Uint8Array(8)}));
  function reset(){
    for(const v of slots){
      v.regs.fill(0);
      Object.assign(v,{playing:false,start:0,second:0,position:0,counter:256,gain:0,triggered:false});
    }
  }
  reset();
  function loadSampleMemory(data,offset,total){
    if(!Number.isInteger(total)||total<0||total>0x100000||!Number.isInteger(offset)||offset<0||offset+data.length>total)
      throw RangeError('Invalid GA20 ROM range (maximum 1 MiB)');
    if(rom.length!==total)rom=new Uint8Array(total);
    rom.set(data,offset);
  }
  function writeRegister(address,value){
    const v=slots[(address>>3)&3],r=v.regs,reg=address&7;
    r[reg]=value;
    if(reg===5)v.gain=Math.floor(r[5]*256/(r[5]+10));
    if(reg!==6)return;
    v.playing=Boolean(value&2);
    if(!v.playing)return;
    v.triggered=true;
    v.start=v.position=(r[0]|r[1]<<8)<<4;
    v.second=(r[2]|r[3]<<8)<<4;
    v.counter=256;
  }
  function advance(frames,out){
    for(let ch=0;ch<4;ch++){
      const v=slots[ch],mix=out && !(muted&(1<<ch));
      for(let i=0;i<frames && v.playing;){
        const byte=rom[v.position];
        if(!byte){v.playing=false;break;}
        const ticks=Math.min(frames-i,Math.max(1,v.counter-v.regs[4]));
        v.counter-=ticks;
        if(v.counter<=v.regs[4]){
          v.counter=256;
          v.position=(v.position+1)&0xfffff;
        }
        const end=i+ticks;
        if(mix){
          const sample=(byte-128)*v.gain/131072;
          while(i<end)out[i++]+=sample;
        }else i=end;
      }
    }
  }
  function settings(ch){
    const {playing,triggered,start,position,second,regs,gain}=slots[ch];
    return {playing,triggered,start,position,second,gain,volume:regs[5],code:regs[4],rate:clock/4/(256-regs[4])};
  }
  return {
    ga20Target:{loadSampleMemory,writeRegister},
    inspection:{settings,advance,active:ch=>slots[ch].playing,get rom(){return rom;}},
    sampleRate:()=>clock/4,reset,dispose(){},clearSampleMemory(){rom=new Uint8Array();},
    processFrames(n){
      const left=new Float32Array(n);
      advance(n,left);
      return {left,right:left.slice()};
    },
    setChannelMuted(ch,on){
      if(!Number.isInteger(ch)||ch<0||ch>=4)throw RangeError('Invalid GA20 channel');
      muted=on?muted|(1<<ch):muted&~(1<<ch);
    },
  };
}
