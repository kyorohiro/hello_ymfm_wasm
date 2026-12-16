// SPDX-License-Identifier: BSD-3-Clause
// Register slots follow fm-audition.js. A mask bit refers to logical OP order.
const firstCarrier=[7,5,4,0], keyBit=[8,32,16,64];

export function observeLevels(consume){
  const levels=[], algorithms=[], gates=[];
  function close(ch){
    const gate=gates[ch];
    gates[ch]=null;
    if(!gate) return;
    for(const series of gate.series.values()) consume(series);
  }
  return (reg,value,time)=>{
    if(reg===null){
      for(let ch=0;ch<8;ch++) close(ch);
      return;
    }
    if(reg===8){
      const ch=value&7;
      close(ch);
      if(value&120) gates[ch]={mask:value,start:time,series:new Map()};
      return;
    }
    const ch=reg&7;
    if(reg>=0x20 && reg<0x28){
      if(algorithms[ch]!==(value&7)) close(ch);
      algorithms[ch]=value&7;
      return;
    }
    if(reg<0x60 || reg>=0x80) return;
    const slot=(reg-0x60)>>3, gate=gates[ch], before=levels[reg];
    const level=levels[reg]=value&127;
    if(!(gate?.mask & keyBit[slot]) || algorithms[ch]===undefined || before===undefined) return;
    if(!gate.series.has(reg)) gate.series.set(reg,{
      reg,channel:ch+1,start:gate.start,algorithm:algorithms[ch],
      role:algorithms[ch]>=firstCarrier[slot]?'carrier':'modulator',
      writes:0,values:[before],times:[],turns:0
    });
    const s=gate.series.get(reg);
    s.writes++;
    if(level===before) return;
    const prior=s.values.at(-2);
    if((level-before)*(before-prior)<0) s.turns++;
    s.values.push(level);
    s.times.push(time);
  };
}

// Use initial level and eight changes only. Scores are in change order, not time.
export function forecast(values){
  if(values.length<9) return null;
  const prefix=values.slice(0,9);
  const lo=Math.min(...prefix), hi=Math.max(...prefix);
  const step=prefix[8]-prefix[7];
  const triangle=prefix.every((v,i)=>!i || Math.abs(v-prefix[i-1])===Math.abs(step))
    && hi>lo && prefix.some((v,i)=>i>0 && i<8 && (v-prefix[i-1])*(prefix[i+1]-v)<0);
  const result={repeat:prefix.slice(1),hold:Array(8).fill(prefix[8])};
  if(triangle){
    const mid=(lo+hi)/2, amplitude=(hi-lo)/2;
    const angle=Math.acos((prefix[8]-mid)/amplitude);
    const increment=-Math.PI*step/(hi-lo);
    result.sine=Array.from({length:8},(_,i)=>Math.round(mid+amplitude*Math.cos(angle+(i+1)*increment)));
    let level=prefix[8], delta=step;
    result.triangle=Array.from({length:8},()=>{
      if(level+delta>hi || level+delta<lo) delta=-delta;
      return level+=delta;
    });
  }
  return result;
}
