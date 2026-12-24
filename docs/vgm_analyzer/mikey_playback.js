// SPDX-License-Identifier: BSD-3-Clause
// Lynx audio and timer documentation, libvgm comparison credits: docs/issues/mikey.md
const signed = value => (value << 24) >> 24;
const timerIndex = reg => reg < 32 ? ((reg & 4) ? reg >> 3 : -1) : (reg >> 3);
export function createMikeyPlayback(clock) {
  if (!Number.isInteger(clock) || clock <= 0 || clock > 32000000)
    throw RangeError('Invalid Mikey clock');
  const regs = new Uint8Array(128);
  // Odd system timers 1,3,5,7 feed audio channels 0–3, in that order.
  const timers = Array.from({length:8},(_,i)=>({base:i<4 ? 4+i*8 : 32+(i-4)*8+4}));
  let time=0, muted=0, pending=0;
  function reset(){
    time=pending=0;
    regs.fill(0);
    for (const t of timers) Object.assign(t,{count:0,done:false,shift:0});
  }
  reset();
  function shift(t) {
    const b=t.base-4, feedback=regs[b+1], ctrl=regs[b+5];
    const taps=(feedback&63)|((feedback&192)<<4)|(ctrl&128);
    let bits=t.shift&taps;
    bits^=bits>>8; bits^=bits>>4; bits^=bits>>2;
    const bit=1^((bits^(bits>>1))&1);
    t.shift=((t.shift<<1)&4095)|bit;
    const value=(ctrl&32 ? signed(regs[b+2]) : 0)+(bit?1:-1)*signed(regs[b]);
    regs[b+2]=Math.min(127,Math.max(-128,value));
  }
  function borrow(index) {
    const t=timers[index], ctrl=regs[t.base+1];
    t.count=ctrl&16 ? regs[t.base] : 0;
    t.done=true;
    if(index>=4) shift(t);
    const next=(index+1)&7;
    if ((regs[timers[next].base+1]&15)===15) pending|=1<<next;
  }
  function spanUntilEvent(limit) {
    if(pending) return 1;
    for(const t of timers){
      const ctrl=regs[t.base+1], div=1<<(ctrl&7);
      if ((ctrl&8) && div!==128 && (!t.done || ctrl&0x50))
        limit=Math.min(limit,(t.count+1)*div-time%div);
    }
    return limit;
  }
  function step(span) {
    // Linked timers consume the last edge before the next independent
    // tick. A chain advances in timer order within the same service cycle.
    for(let i=0;pending && i<8;i++){
      if(!(pending&(1<<i))) continue;
      pending&=~(1<<i);
      const t=timers[i], ctrl=regs[t.base+1];
      if((ctrl&15)!==15 || (t.done && !(ctrl&0x50)))continue;
      if(t.count) t.count--; else borrow(i);
    }
    for(let i=0;i<8;i++){
      const t=timers[i], ctrl=regs[t.base+1], div=1<<(ctrl&7);
      if(!(ctrl&8) || div===128 || (t.done && !(ctrl&0x50)))continue;
      t.count-=Math.floor((time%div+span)/div);
      if(t.count<0) borrow(i);
    }
    time+=span;
  }
  function advance(frames) {
    while(frames>0){
      const span=spanUntilEvent(frames);
      step(span);
      frames-=span;
    }
  }
  function writeRegister(reg,value) {
    const old=regs[reg];
    regs[reg]=value;
    if (reg>=64) return;
    const index=timerIndex(reg);
    if (index<0) return;
    const t=timers[index];
    if (reg===t.base-1) t.shift=(t.shift&0xf00)|value;
    if (reg===t.base+1) {
      if(value&64)t.done=false;
      if((old^value)&15)pending&=~(1<<index);
    }
    if (reg===t.base+2) t.count=value;
    if (reg===t.base+3) {
      if(value&2){if(t.count)t.count--;else borrow(index);}
      t.done=!!(value&8);
      t.shift=(t.shift&255)|((value&240)<<4);
    }
  }
  function gain(ch,left) {
    const mask=(left?16:1)<<ch;
    return regs[80]&mask ? 0 : regs[68]&mask ? (regs[64+ch]>>(left?4:0))&15 : 15;
  }
  function settings(ch) {
    const b=32+8*ch, t=timers[4+ch], ctrl=regs[b+5];
    return {volume:signed(regs[b]), output:signed(regs[b+2]),feedback:regs[b+1],
      shift:t.shift,control:ctrl,backup:regs[b+4],count:t.count,done:t.done,
      left:gain(ch,true),right:gain(ch,false)};
  }
  return {
    mikeyTarget:{writeRegister}, inspection:{settings,advance},
    sampleRate:()=>clock/16, reset, dispose(){},
    setChannelMuted(ch,on) {
      if(!Number.isInteger(ch)||ch<0||ch>=4)throw RangeError('Invalid Mikey channel');
      muted=on ? muted|(1<<ch) : muted&~(1<<ch);
    },
    processFrames(n){
      const left=new Float32Array(n), right=new Float32Array(n);
      const gains=timers.slice(4).map((_,ch)=>muted&(1<<ch) ? [0,0] : [gain(ch,true),gain(ch,false)]);
      // Output holds between underflows. Skip directly to the next
      // independent underflow; links cannot fire earlier than their source.
      for(let i=0;i<n;){
        const span=spanUntilEvent(n-i);
        let l=0, r=0;
        for(let ch=0;ch<4;ch++){
          const value=signed(regs[34+8*ch]);
          l+=value*gains[ch][0]; r+=value*gains[ch][1];
        }
        left.fill(l/8192,i,i+span); right.fill(r/8192,i,i+span);
        step(span);
        i+=span;
      }
      return {left,right};
    }
  };
}
