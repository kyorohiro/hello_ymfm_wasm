// SPDX-License-Identifier: BSD-3-Clause
// Isolated FM, PSG and DAC track ticks, before tempo scheduling and SFX ownership.
import {decodeSonic3,sonic3Envelope,sonic3Voice} from './sonic3.js';
import {restartMod} from './modulation.js';

const signed=n=>n<<24>>24;
const slots=[0,8,4,12];
const groups=[0x30,0x50,0x60,0x70,0x80];

export function sonic3FM(song,track,options,write) {
  return startTrack(song,track,options,write,false);
}

export function sonic3PSG(song,track,options,write) {
  return startTrack(song,track,options,write,true);
}

export function sonic3DAC(song,track,options,write,request) {
  if(track.label!=='DAC' || typeof request!=='function') throw Error('Expected DAC track and request callback');
  return startTrack(song,track,options,write,false,request);
}

function startTrack(song,track,{driver,bank,shared,songs,bankAt,onVoice,onTempo,onRequest,sfxControl,writeNoise,overridden},write,psg,request) {
  const validLabel=request || (psg?/^PSG[1-3]$/:/^FM[1-6]$/).test(track.label);
  if(song.profile!=='sonic3' || !validLabel || driver?.length!==7168)
    throw Error('Expected retail Sonic 3 track and driver');
  const ch=request?5:Number(track.label.slice(-1))-1,port=Number(ch>=3),channel=ch%3;
  const t={...track,wait:1,divider:song.divider,pan:192,gate:0,fill:0,
    stack:[],loops:new Map(),pitch:0,detune:0,hold:false,rest:false,stopped:false,
    drum:0,noise:0,cursor:0,modId:psg&&!song.sfx?song.bytes[10+4*song.bytes[2]+6*ch]:0,enabled:false,bend:0,delay:0,speed:0,delta:0,steps:0};
  const latch=128+32*ch;
  function silence() {
    t.rest=true;
    t.level=15;
    t.key=false;
    write(latch+31);
    if(t.noise) write(0xff);
  }
  function attenuation() {
    let offset=0;
    if(t.envelope) {
      if(t.envelope>39) throw Error('Unknown Sonic 3 PSG envelope');
      const ptr=0x1387+2*(t.envelope-1);
      const base=driver[ptr]+256*driver[ptr+1];
      for(let guard=0;;guard++) {
        if(guard>=256) throw Error('PSG envelope cycle');
        const v=driver[base+t.cursor];
        if(v===undefined) throw Error('Missing PSG envelope');
        if(v<128) { offset=v; t.cursor=(t.cursor+1)&255; break; }
        if(v===0x81) { t.rest=true; return; }
        if(v===0x83) return silence();
        // Like the modulation reader, $102C reads low RAM at cursor + 1.
        t.cursor=v===0x80?0:driver[t.cursor+1];
      }
    }
    if(t.rest) return;
    const level=(t.volume+offset)&255;
    const value=((latch|(level&16?15:level))+16+(t.noise?32:0))&255;
    t.level=value&15;
    t.key=t.level!==15;
    write(value);
  }
  const output=(reg,value)=>write(reg+channel,value&255,port);
  function key(on) {
    t.key=on;
    write(0x28,(on?240:0)+channel+4*port,0);
  }
  function levels() {
    const source=t.voice??driver.subarray(0,4);
    for(const [i,slot] of slots.entries()) {
      const level=source[(t.voice?21:0)+i];
      output(0x40+slot,(level+(level&128?t.volume:0))&127);
    }
  }
  function load(row) {
    for(let i=0;i<4;i++) output(0x80+i*4,255);
    t.voiceId=row.instrument;
    t.voice=sonic3Voice(song,row,shared,songs,bankAt);
    const owner=row.musicId===undefined?song:songs.get(row.musicId);
    onVoice?.(owner.voice+25*row.instrument);
    programVoice();
  }
  function programVoice() {
    output(0xb4,t.pan);
    output(0xb0,t.voice[0]);
    let pos=1;
    for(const base of groups) for(const slot of slots) output(base+slot,t.voice[pos++]);
    levels();
  }
  function frequency() {
    let value=(t.pitch+t.detune)&65535;
    if(t.modId===128) {
      if(!t.mod) throw Error('Missing MOD parameters');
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
    if(psg) {
      if(overridden?.()) return false;
      write(latch|(value&15));
      const packed=(value&240)|(value>>8);
      write(((packed>>4)|(packed<<4))&255);
      attenuation();
      return true;
    }
    output(0xa4,value>>8);
    output(0xa0,value);
    return true;
  }
  function event(row) {
    const {op,raw}=row;
    if(op<128 || raw.length===2) t.length=(raw.at(-1)*t.divider)&255;
    t.wait=t.length;
    if(request) {
      if(row.op>=128) t.drum=row.op;
      if(t.drum!==128) {
        if(!t.hold) key(false);
        write(0x27,0,0);
        request(t.drum&127);
      }
      return;
    }
    if(!psg && !t.hold) key(false);
    if(op>=128) {
      t.rest=op===128;
      if(t.rest && psg) silence();
      if(!t.rest) {
        const index=(op-129+t.transpose)&255;
        const p=(song.knuckles?0x1d:0)+(psg?0xa88+2*index:0xb30+2*(index%12));
        t.pitch=(driver[p]|driver[p+1]<<8|(psg?0:Math.floor(index/12)<<11))&65535;
      }
    }
    if(!t.hold) {
      t.cursor=0;
      t.gate=t.fill;
      t.env=null;
      // REST clears speed and the low bend byte but skips modulation restart.
      t.speed=0; t.bend&=0xff00;
      if(!t.rest) restartMod(t);
    }
    if(!t.rest && frequency() && !psg && !t.hold && t.pitch) key(true);
  }
  function tick() {
    if(t.stopped) return;
    t.wait=(t.wait-1)&255;
    if(t.wait) {
      if(request) return;
      if(t.rest && !psg) return;
      if(t.gate && !--t.gate) return psg?silence():key(false);
      if(!t.env?.state.held) frequency();
      return;
    }
    const eventPc=t.pc; // END leaves the driver pointer at the start of this event.
    t.rest=false;
    if(!request) t.hold=false;
    for(let i=0;i<1024;i++) {
      const row=decodeSonic3(song,t.pc,t.label);
      const {op,raw,target}=row,a=raw[1];
      t.last=row;
      t.pc=row.next;
      if(op<224) return event(row);
      if(psg) {
        if(op===0xef || op===0xf5) { t.envelope=raw.at(-1); continue; }
        if(op===0xf3) {
          // The driver sends both mode writes even while an SFX owns PSG3.
          const modeWrite=writeNoise??write;
          modeWrite(0xdf);
          t.noise=a;
          modeWrite(a||0xff);
          continue;
        }
        if(op===0xe4) { t.volume=15-((a>>3)&15); continue; }
        if(op===0xe0 || op===0xe5 || op===0xe6) continue;
        if(op===0xec) {
          t.rest=false; t.cursor=(t.cursor-1)&255;
          t.volume=Math.min(15,(t.volume+a)&255);
          continue;
        }
        if(op===0xf2) {
          t.stopped=true;
          t.resumePc=eventPc;
          t.key=false;
          const send=writeNoise??write;
          send(latch+31);
          if(t.noise) send(255);
          send(255);
          return;
        }
      }
      switch(op) {
        case 0xfc:
          if(!sfxControl) throw Error('CONTINUE outside SFX');
          if(sfxControl.continuation) {
            sfxControl.continuation--;
            t.pc=target;
          } else sfxControl.continuous=null;
          break;
        case 0xe9:
          if(!sfxControl) throw Error('REV outside SFX');
          t.transpose=signed(t.transpose+sfxControl.rev);
          if(t.transpose!==16) sfxControl.rev=(sfxControl.rev+1)&255;
          break;
        case 0xe2: onRequest?.(a); break;
        case 0xf5: break;
        case 0xe0: t.pan=(t.pan&63)|a; output(0xb4,t.pan); break;
        case 0xe1: t.detune=signed(a); break;
        case 0xe4: t.volume=127-(a&127); levels(); break;
        case 0xe5: case 0xe6:
          t.volume=Math.max(0,Math.min(127,t.volume+signed(raw[raw.length-1])));
          levels(); break;
        case 0xe7: t.hold=true; break;
        case 0xe8: t.fill=t.gate=(a*t.divider)&255; break;
        case 0xeb: if(t.loops.get(a)===1) {t.loops.delete(a);t.pc=target;} break;
        case 0xed: t.transpose=signed(a-0x40); break;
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
          if(t.stack.length>=32) throw Error('Track call depth exceeded');
          t.stack.push(t.pc); t.pc=target; break;
        case 0xf9:
          if(!t.stack.length) throw Error('Track return without call');
          t.pc=t.stack.pop(); break;
        case 0xfa: t.modId&=127; t.enabled=false; break;
        case 0xfb: t.transpose=signed(t.transpose+a); break;
        case 0xff: if(sfxControl && a===7) {sfxControl.rev=0; break;} if(a===0) {onTempo?.(raw[2]); break;} throw Error('Unsupported meta '+a);
        case 0xf2: t.stopped=true; t.resumePc=eventPc; if((!request && !song.sfx) || !t.hold) key(false); return;
        default: throw Error('Unsupported track command '+op.toString(16));
      }
    }
    throw Error('Too many commands in track tick');
  }
  function restore() {
    if(t.stopped) return;
    if(psg) {
      if(t.noise) write(t.noise);
    } else {
      t.key=false;
      if(track.label==='FM3') write(0x27,15,0);
      if(t.voice) programVoice();
    }
  }
  function resumeFM() {
    t.volume=(t.volume+64)&255;
    t.voice=sonic3Voice(song,{instrument:t.voiceId??0},shared,songs,bankAt);
    t.key=false;
    programVoice();
  }
  return {tick,state:t,restore,resumeFM,levels};
}
