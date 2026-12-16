// SPDX-License-Identifier: BSD-3-Clause
import {Ym2151VoiceInspector} from '../docs/js/playground_ym2151_inspector.js';

export function modulationTotals(){
  return {
    rateWrites:0,waveWrites:0,resetAssertions:0,pmDepthWrites:0,amDepthWrites:0,
    nonzeroPMD:0,nonzeroAMD:0,nonzeroPMS:0,nonzeroAMS:0,amEnableWrites:0,
    gates:0,pmConfigured:0,amConfigured:0,
    heldChanges:{kc:0,kf:0,tl:0},withChanges:{kc:0,kf:0,tl:0},
    reversals:{kf:0,tl:0},examples:{},kfIntervals:[]
  };
}

// A gate spans a nonzero key command up to the next key command on that channel.
// Count configuration, not audible modulation or inferred driver instructions.
export function observeModulation(totals,songHash){
  const chip=new Ym2151VoiceInspector(), r=chip.registers;
  const seen=new Set(), gates=Array(8);
  function check(ch){
    const gate=gates[ch];
    if(!gate || (r[1]&2)) return;
    const sensitivity=r[0x38+ch];
    if(!gate.pm && chip.pmDepth && (sensitivity&0x70)){
      gate.pm=true;
      totals.pmConfigured++;
    }
    if(!gate.am && chip.amDepth && (sensitivity&3) &&
      [0,16,8,24].some((offset,i)=>(chip.keyMasks[ch]&(1<<i)) && (r[0xa0+offset+ch]&128))){
      gate.am=true;
      totals.amConfigured++;
    }
  }
  return (reg,value,sample)=>{
    const ch=reg&7, old=r[reg], known=seen.has(reg);
    seen.add(reg);
    chip.observeWrite(reg,value);
    if(reg===8){
      const channel=value&7;
      gates[channel]=null;
      if(chip.keyMasks[channel]){
        totals.gates++;
        gates[channel]={sample,series:new Map(),changed:new Set(),patterns:new Set()};
        check(channel);
      }
      return;
    }
    if(reg===0x18) totals.rateWrites++;
    if(reg===0x1b) totals.waveWrites++;
    if(reg===1 && (value&2)) totals.resetAssertions++;
    if(reg===0x19){
      if(value&128){
        totals.pmDepthWrites++;
        if(chip.pmDepth) totals.nonzeroPMD++;
      }else{
        totals.amDepthWrites++;
        if(chip.amDepth) totals.nonzeroAMD++;
      }
    }
    if(reg===1 || reg===0x19) for(let i=0;i<8;i++) check(i);
    if(reg>=0x38 && reg<0x40){
      if(value&0x70) totals.nonzeroPMS++;
      if(value&3) totals.nonzeroAMS++;
      check(ch);
    }
    if(reg>=0xa0 && reg<0xc0){
      if(value&128) totals.amEnableWrites++;
      check(ch);
    }
    const gate=gates[ch];
    if(!gate) return;
    if(reg>=0x30 && reg<0x38){
      if(gate.lastKf!==undefined) totals.kfIntervals.push(sample-gate.lastKf);
      gate.lastKf=sample;
    }
    if(!known) return;
    const kind=reg>=0x28 && reg<0x30?'kc':reg>=0x30 && reg<0x38?'kf':reg>=0x60 && reg<0x80?'tl':null;
    if(!kind) return;
    if(kind==='tl' && !(chip.keyMasks[ch]&[1,4,2,8][(reg-0x60)>>3])) return;
    const mask=kind==='kf'?252:127;
    const direction=Math.sign((value&mask)-(old&mask));
    if(!direction){
      if(kind==='kf') gate.newKc=false;
      return;
    }
    totals.heldChanges[kind]++;
    if(!gate.changed.has(kind)){
      gate.changed.add(kind);
      totals.withChanges[kind]++;
    }
    // Do not treat wrapping the fractional pitch across KC as vibrato.
    if(kind==='kc'){
      gate.series.delete(0x30+ch);
      gate.newKc=true;
      return;
    }
    if(kind==='kf' && gate.newKc){gate.newKc=false;return;}
    const series=gate.series.get(reg)??{turns:0,direction};
    if(direction!==series.direction) series.turns++;
    series.direction=direction;
    gate.series.set(reg,series);
    if(series.turns>=4 && !gate.patterns.has(kind)){
      gate.patterns.add(kind);
      totals.reversals[kind]++;
      totals.examples[kind]??={songHash,channel:ch+1,register:reg,gate:gate.sample,sample};
    }
  };
}

export function modulationReport({kfIntervals,...counts}){
  const sorted=kfIntervals.slice().sort((a,b)=>a-b);
  const percentiles=[0.25,0.5,0.75].map(q=>sorted[Math.floor(q*(sorted.length-1))]??null);
  return {...counts,kfIntervals:{count:sorted.length,percentiles}};
}
