// SPDX-License-Identifier: BSD-3-Clause
// Isolated FM track ticks, before tempo scheduling and SFX ownership.
import {decodeSonic3,sonic3Envelope,sonic3Voice} from './sonic3.js';
import {restartMod} from './modulation.js';

const signed=n=>n<<24>>24;
const slots=[0,8,4,12];
const groups=[0x30,0x50,0x60,0x70,0x80];

export function sonic3FM(song,track,{driver,bank,shared,songs,bankAt,onVoice},write) {
  if(song.profile!=='sonic3' || !/^FM[1-6]$/.test(track.label) || driver?.length!==7168)
    throw Error('Expected retail Sonic 3 FM track and driver');
  const ch=Number(track.label.slice(2))-1,port=Number(ch>=3),channel=ch%3;
  const t={...track,wait:1,divider:song.divider,pan:192,gate:0,fill:0,
    stack:[],loops:new Map(),pitch:0,detune:0,hold:false,rest:false,stopped:false,
    modId:0,enabled:false,bend:0,delay:0,speed:0,delta:0,steps:0};
  const output=(reg,value)=>write(reg+channel,value&255,port);
  const key=on=>write(0x28,(on?240:0)+channel+4*port,0);
  function levels() {
    const source=t.voice??driver.subarray(0,4);
    for(const [i,slot] of slots.entries()) {
      const level=source[(t.voice?21:0)+i];
      output(0x40+slot,(level+(level&128?t.volume:0))&127);
    }
  }
  function load(row) {
    for(let i=0;i<4;i++) output(0x80+i*4,255);
    t.voice=sonic3Voice(song,row,shared,songs,bankAt);
    const owner=row.musicId===undefined?song:songs.get(row.musicId);
    onVoice?.(owner.voice+25*row.instrument);
    output(0xb4,t.pan);
    output(0xb0,t.voice[0]);
    let pos=1;
    for(const base of groups) for(const slot of slots) output(base+slot,t.voice[pos++]);
    levels();
  }
  function frequency() {
    let value=(t.pitch+t.detune)&65535;
    if(t.modId===128) {
      t.delay=(t.delay-1)&255;
      if(!t.delay) {
        t.delay=1;
        t.speed=(t.speed-1)&255;
        if(!t.speed) {
          t.speed=t.mod[2];
          t.bend=(t.bend+t.delta)&65535;
        }
        value=(value+t.bend)&65535;
        t.steps=(t.steps-1)&255;
        if(!t.steps) {
          t.steps=t.mod[4];
          t.delta=signed(-t.delta);
        }
      }
    } else if(t.modId) {
      t.env??=sonic3Envelope(bank,t.modId,driver);
      value=t.env.step(value);
      if(value===null) return false;
    }
    output(0xa4,value>>8);
    output(0xa0,value);
    return true;
  }
  function event(row) {
    if(!t.hold) key(false);
    const {op,raw}=row;
    if(op>=128) {
      t.rest=op===128;
      if(!t.rest) {
        const index=(op-129+t.transpose)&255;
        const p=0xb30+2*(index%12);
        t.pitch=(driver[p]|driver[p+1]<<8|Math.floor(index/12)<<11)&65535;
      }
    }
    if(op<128 || raw.length===2) t.length=(raw[raw.length-1]*t.divider)&255;
    t.wait=t.length;
    if(!t.hold) {
      t.gate=t.fill;
      t.env=null;
      // REST clears speed and the low bend byte but skips modulation restart.
      t.speed=0; t.bend&=0xff00;
      if(!t.rest) restartMod(t);
    }
    if(!t.rest && frequency() && !t.hold && t.pitch) key(true);
  }
  function tick() {
    if(t.stopped) return;
    t.wait=(t.wait-1)&255;
    if(t.wait) {
      if(t.rest) return;
      if(t.gate && !--t.gate) return key(false);
      if(!t.env?.state.held) frequency();
      return;
    }
    t.rest=t.hold=false;
    for(let i=0;i<1024;i++) {
      const row=decodeSonic3(song,t.pc,t.label);
      const {op,raw,target}=row,a=raw[1];
      t.pc=row.next;
      if(op<224) return event(row);
      switch(op) {
        case 0xe2: case 0xf5: break;
        case 0xe0: t.pan=(t.pan&63)|a; output(0xb4,t.pan); break;
        case 0xe1: t.detune=signed(a); break;
        case 0xe4: t.volume=127-(a&127); levels(); break;
        case 0xe5: case 0xe6:
          t.volume=Math.max(0,Math.min(127,t.volume+signed(raw[raw.length-1])));
          levels(); break;
        case 0xe7: t.hold=true; break;
        case 0xe8: t.fill=t.gate=(a*t.divider)&255; break;
        case 0xeb: if(t.loops.get(a)===1) {t.loops.delete(a);t.pc=target;} break;
        case 0xef: load(row); break;
        case 0xf0: t.modId=128; t.mod=raw; t.enabled=true; break;
        case 0xf1: case 0xf4: t.modId=row.modulation; t.enabled=false; t.env=null; break;
        case 0xf6: t.pc=target; break;
        case 0xf7: {
          const n=((t.loops.get(a)||raw[2])-1)&255;
          t.loops.set(a,n);
          if(n) t.pc=target;
          break;
        }
        case 0xf8:
          if(t.stack.length>=32) throw Error('FM call depth exceeded');
          t.stack.push(t.pc); t.pc=target; break;
        case 0xf9:
          if(!t.stack.length) throw Error('FM return without call');
          t.pc=t.stack.pop(); break;
        case 0xfa: t.modId&=127; t.enabled=false; break;
        case 0xfb: t.transpose=signed(t.transpose+a); break;
        case 0xff: if(a===0) break; throw Error('Unsupported meta '+a);
        case 0xf2: t.stopped=true; key(false); return;
        default: throw Error('Unsupported FM command '+op.toString(16));
      }
    }
    throw Error('Too many commands in FM tick');
  }
  return {tick,state:t};
}
