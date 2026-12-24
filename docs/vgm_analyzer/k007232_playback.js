// SPDX-License-Identifier: BSD-3-Clause
// Konami K007232. Register conventions and comparison notes: docs/issues/k007232.md
export function createK007232Playback(clock){
  if(!Number.isInteger(clock)||clock<128||clock>32000000)throw RangeError('Invalid K007232 clock');
  const rate=Math.floor(clock/128);
  let rom=new Uint8Array(), muted=0;
  const voices=[{},{}];
  const regs=new Uint8Array(22);
  function reset(){
    regs.fill(0);
    voices.forEach((v,ch)=>Object.assign(v,{playing:false,triggered:false,bank:0,start:0,pos:0,
      remaining:4096,period:4096,left:ch?0:255,right:ch?255:0}));
  }
  reset();
  function loadSampleMemory(data,offset,total){
    if(!Number.isInteger(total)||total<0||total>0x2000000||!Number.isInteger(offset)||offset<0||data.length>total-offset)
      throw RangeError('Invalid K007232 ROM range');
    if(total!==rom.length)rom=new Uint8Array(total).fill(255);
    rom.set(data,offset);
  }
  function writeRegister(reg,value){
    // VGM represents reads via register 1F. Only trigger reads have side effects.
    if(reg===31){
      if(value!==5 && value!==11)return;
      reg=value;
    }
    if(reg>=regs.length)return;
    regs[reg]=value;
    if(reg>=20){voices[reg-20].bank=value*0x20000;return;}
    if(reg>=16){voices[(reg-16)>>1][reg&1?'right':'left']=value;return;}
    if(reg>=12)return;
    const ch=reg<6?0:1,b=6*ch,v=voices[ch];
    if(reg===b+5){
      v.playing=v.triggered=true;
      v.pos=v.start;
      v.remaining=4096;
    }else if(reg>=b+2){
      v.start=regs[b+2]+256*regs[b+3]+65536*(regs[b+4]&1);
    }else{
      const hi=regs[b+1],lo=regs[b],mode=(hi>>4)&3;
      // Clamp zero divisors in the experimental modes to a full counter cycle.
      v.period=(mode===1?lo*16:mode===2?(hi&15)*256:4096-((hi&15)*256+lo))||4096;
    }
  }
  function advance(frames,left,right){
    for(let ch=0;ch<2;ch++){
      const v=voices[ch],mix=left && !(muted&(1<<ch));
      const loop=regs[13]&(1<<ch);
      for(let i=0;i<frames&&v.playing;i++){
        const byte=rom[v.bank+v.pos];
        if(byte===undefined)break;
        if(mix){
          const sample=((byte&127)-64)/32768;
          left[i]+=sample*v.left;right[i]+=sample*v.right;
        }
        v.remaining-=32;
        while(v.remaining<0&&v.playing){
          v.remaining+=v.period;
          v.pos++;
          const next=rom[v.bank+(v.pos&0x1ffff)];
          if(next===undefined)v.playing=false;
          else if(v.pos===0x20000||next&128){
            if(loop)v.pos=v.start;
            else v.playing=false;
          }
        }
      }
    }
  }
  function settings(ch){
    const v=voices[ch];
    return {playing:v.playing,triggered:v.triggered,bank:v.bank>>>17,start:v.bank+v.start,
      position:v.bank+v.pos,code:4096-v.period,rate:rate*32/v.period,
      left:v.left,right:v.right,loop:Boolean(regs[13]&(1<<ch))};
  }
  return {k007232Target:{writeRegister,loadSampleMemory},
    inspection:{settings,advance,active:ch=>voices[ch].playing,get rom(){return rom;}},
    reset,dispose(){},sampleRate:()=>rate,clearSampleMemory(){rom=new Uint8Array();},
    processFrames(n){
      const left=new Float32Array(n),right=new Float32Array(n);
      advance(n,left,right);
      return {left,right};
    },
    setChannelMuted(ch,on){
      if(ch!==0&&ch!==1)throw RangeError('Invalid K007232 channel');
      muted=on?muted|(1<<ch):muted&~(1<<ch);
    }};
}
