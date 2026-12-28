// SPDX-License-Identifier: BSD-3-Clause
import {checkDriver} from './dac.js';
import {restartMod,advanceMod} from './modulation.js';

// These offsets apply to one uncompressed driver only. Never execute the input.
export function readPSG(bytes) {
  checkDriver(bytes);
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const periods=Array.from({length:70},(_,i)=>view.getUint16(0x359+i*2,true));
  const envelopes=[null];
  for(let i=0;i<13;i++) {
    const start=view.getUint16(0x1029+i*2,true);
    const end=bytes.indexOf(0x80,start);
    if(end<start) throw Error('Unterminated PSG envelope');
    envelopes.push(bytes.slice(start,end));
  }
  // Some noise effects index past the nominal table. Only the low
  // address byte changes. Keep these reads local to the supplied driver.
  const overflow=Array.from({length:10},(_,i)=>view.getUint16(0x300+((0x59+2*(70+i))&255),true));
  return {periods,envelopes,overflow,sfxPriority:bytes.slice(0xfd8,0x1029)};
}

export function initPSG(t,bank,write) {
  if(!t.label.startsWith('PSG')) return null;
  return {bank,write,latch:0x80+32*(Number(t.label.slice(3))-1),volume:t.volume,
    voiceId:t.envelope,transpose:t.transpose,gate:0,fill:0,detune:0,bend:0,
    key:false,hold:false,index:0,enabled:false,level:15};
}
const signed=x=>x<<24>>24;
function mute(p) {
  p.key=false;
  p.level=15;
  p.write(p.latch|31);
}
export function commandPSG(p,{op,raw}) {
  const a=raw[1];
  switch(op) {
    case 0xe1: p.detune=signed(a); break;
    case 0xe7: p.hold=true; break;
    case 0xe8: p.gate=p.fill=a; break;
    case 0xe9: p.transpose=signed(p.transpose+a); break;
    case 0xe6:
    case 0xec: p.volume=(p.volume+a)&255; break;
    case 0xf0: p.enabled=true; p.mod=raw; restartMod(p); break;
    case 0xf1: p.enabled=true; break;
    case 0xf2: mute(p); break;
    case 0xf3: p.noise=a; p.latch=0xe0; p.write(a); break;
    case 0xf4: p.enabled=false; break;
    case 0xf5: p.voiceId=a; break;
  }
}
function pitch(p,modulated=false) {
  const period=(p.period+p.detune+(modulated?p.bend:0))&1023;
  p.write(Math.min(p.latch,0xc0)|(period&15));
  p.write(period>>4);
}
export function attenuation(base,delta) {
  return Math.min(15,(base+delta)&255);
}
function volume(p) {
  let delta=0;
  if(p.voiceId) {
    const env=p.bank.envelopes[p.voiceId];
    if(!env) throw Error('Unknown PSG envelope '+p.voiceId);
    if(p.index>=env.length) return; // Retail $80 holds the last attenuation.
    delta=env[p.index++];
  }
  if(!p.key || (p.hold && p.fill && !p.gate)) return;
  // Without a PSG envelope, retail bypasses the attenuation clamp.
  // Addition after the latch OR can even wrap a noise write to $00.
  if(p.bank.sonic1 && !p.voiceId) {
    const value=((p.latch|p.volume)+16)&255;
    p.write(value);
    if((value&0xf0)===(p.latch|16)) p.level=value&15;
    return;
  }
  p.level=attenuation(p.volume,delta);
  p.write(p.latch|16|p.level);
}
// Sonic 1 retail reads beyond its 70 periods into the 68000 dispatcher.
// Only the observed indices are modeled. All observed words are nonnegative.
// Store the low ten PSG bits, not a copy of the driver. See SOURCES.md.
const retailDividers=new Map([[70,69],[73,763],[75,0],[79,0],[125,0],[126,922],[127,540]]);

export function updatePSG(t,trigger) {
  const p=t.psg;
  if(trigger) {
    if(!p.hold) {
      p.index=0;
      if(!p.bank.sonic1) p.bend=0;
      p.gate=p.fill;
      restartMod(p);
    }
    if(t.event==null || t.event===128) {
      if(t.last.op===128) mute(p);
      if(p.bank.sonic1) volume(p);
      return;
    }
    // A duration without a new note reuses the saved frequency on 68000.
    const reuse=p.bank.sonic1 && t.last?.op<128 && p.pitchIndex!=null;
    const i=reuse?p.pitchIndex:(t.event-129+p.transpose)&127;
    p.pitchIndex=i;
    p.period=p.bank.periods[i] ?? (p.bank.sonic1?retailDividers.get(i):p.bank.overflow?.[i-70]);
    if(p.bank.sonic1 && i>=70) {
      if(p.period==null) {
        p.skipped=(p.skipped??0)+1;
        return mute(p);
      }
      p.outOfTable=(p.outOfTable??0)+1;
    }
    if(p.period&0x8000) { p.key=false; return; }
    if(p.period==null) throw Error(t.label+' pitch outside PSG table: '+i);
    p.key=true;
    pitch(p);
  } else if(p.gate && !--p.gate) return mute(p);
  // The envelope cursor advances before the driver checks the rest flag.
  if(trigger || p.voiceId) volume(p);
  // The 68000 advances modulation during rests but suppresses PSG writes.
  if(p.bank.sonic1 ? trigger : !p.key) return;
  if(advanceMod(p) && p.key) pitch(p,true);
}
