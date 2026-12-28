// SPDX-License-Identifier: BSD-3-Clause
// Sonic 2 retail pitch calibration, checked against the local 0925 driver.
// Index zero is B below C. A4:A0 uses 11 F-number bits plus the block.
const octave = [15.39,16.35,17.34,18.36,19.45,20.64,21.84,23.13,24.51,25.98,27.53,29.15]
  .map(hz => Math.round(hz * 2**21 * 144 / 7670454));
const signed = n => (n << 24) >> 24;
export function pitchWord(index) {
  if (index < 0 || index >= 96) throw Error('FM pitch outside the 96-entry table: '+index);
  return (Math.floor(index/12)<<11) | octave[index%12];
}

export function readVoice(song, id) {
  const offset = song.voice - song.base + id*25;
  if (!Number.isInteger(id) || id<0 || !song.voice || offset<0 || offset+25>song.bytes.length)
    throw Error('Missing local FM voice '+id);
  if(song.profile!=='sonic1') song.offset(song.voice);
  return song.bytes.subarray(offset,offset+25);
}

import {restartMod,advanceMod} from './modulation.js';

function output(t,base,value,write) {
  write(base+t.fm.channel%3,value&255,t.fm.channel>=3 ? 1 : 0);
}
// Native voice byte order, expressed as YM2612 register slot indices.
const z80Slots=[0,1,2,3], m68kSlots=[0,2,1,3];
// Retail SendVoiceTL uses the global RAM base for the SFX voice
// pointer. With a cleared pointer, voice 0 reads vector bytes 21–24.
const retailEffectTL=[0,3,242,0];
function levels(t,write,loading=false,specialBank) {
  const f=t.fm;
  if (!f.voice) return;
  // Register order is OP1, OP3, OP2, OP4. Only output slots follow volume.
  // The global offset aliases the special voice pointer, even after D0 ends.
  let source=f.voice;
  if(f.sonic1 && f.effect && !loading && f.voiceId===0)
    source=specialBank?.voice ? readVoice(specialBank,0) : null;
  const algorithm=f.voice[0]&7;
  const mask=algorithm<4 ? 8 : algorithm===4 ? 12 : algorithm===7 ? 15 : 14;
  const slots=f.sonic1?m68kSlots:z80Slots;
  for(let i=0;i<4;i++) {
    const slot=slots[i],carrier=mask&(1<<slot);
    const value=(source?source[21+i]:retailEffectTL[i])+(carrier?f.volume:0);
    if(f.sonic1 && !loading && (!carrier || value>255)) continue;
    output(t,0x40+4*slot,value,write);
  }
}
function frequency(t,write,modulated=false) {
  const f=t.fm;
  const value=(f.pitch+f.detune+(modulated?f.bend:0))&65535;
  output(t,0xa4,value>>8,write);
  output(t,0xa0,value,write);
}
function key(t,on,write) {
  const f=t.fm;
  f.key=on;
  write(0x28,(on?0xf0:0)+f.channel+(f.channel>=3?1:0),0);
}
export function initFM(t,sonic1=false) {
  if (!t.label.startsWith('FM')) return null;
  return {sonic1,channel:Number(t.label.slice(2))-1,pan:0xc0,volume:t.volume,transpose:t.transpose,
    detune:0,bend:0,fill:0,gate:0,hold:false,key:false,pitch:0,enabled:false,voiceId:null};
}
export function writeVoice(t,write) {
  const f=t.fm;
  output(t,0xb0,f.voice[0],write);
  let index=1;
  for(const base of [0x30,0x50,0x60,0x70,0x80])
    for(const slot of f.sonic1?m68kSlots:z80Slots) output(t,base+slot*4,f.voice[index++],write);
  if(f.sonic1) levels(t,write,true);
  output(t,0xb4,f.pan,write);
  if(!f.sonic1) levels(t,write);
}
export function commandFM(song,t,row,write,specialBank) {
  const f=t.fm;
  const {op,raw}=row, arg=raw[1];
  switch(op) {
    case 0xe0: f.pan=(f.pan&0x37)|arg; output(t,0xb4,f.pan,write); break;
    case 0xe1: f.detune=signed(arg); break;
    case 0xe6:
      f.volume=(f.volume+arg)&255;
      if(f.volume>=128) break;
      // Before the first VOICE the retail TL pointer and mask are zero.
      if(!f.voice && song.initialTL) {
        for(let i=0;i<4;i++) output(t,0x40+i*4,song.initialTL[i],write);
      } else levels(t,write,false,specialBank);
      break;
    case 0xe7: f.hold=true; break;
    case 0xe8: f.fill=f.gate=arg; break;
    case 0xe9: f.transpose=signed(f.transpose+arg); break;
    case 0xef: {
      f.voice=readVoice(song,arg);
      f.voiceId=arg;
      writeVoice(t,write);
      break;
    }
    case 0xf0: f.enabled=true; f.mod=raw; restartMod(f); break;
    case 0xf1: f.enabled=true; break;
    case 0xee: if(f.sonic1) key(t,false,write); break;
    case 0xf2: key(t,false,write); break;
    case 0xf4: f.enabled=false; break;
    case 0xf9: write(0x88,15,0); write(0x8c,15,0); break;
  }
}

// Called once per music update even on frames without a tempo carry.
export function updateFM(t,write,trigger) {
  const f=t.fm;
  if (trigger) {
    if (!f.hold) key(t,false,write);
    if (!f.hold) {
      f.gate=f.fill;
      if (f.sonic1) restartMod(f); // FinishTrackUpdate includes rests.
    }
    if (t.event == null || t.event===0x80) {
      f.pitch=0;
      return;
    }
    // Duration-only rows bypass FMSetFreq, even after a transpose.
    if (!(f.sonic1 && t.last?.op<128)) {
      const index=(t.event-128+f.transpose)&127;
      // Index 96 reads the word immediately after the retail FM table.
      f.pitch=f.sonic1 && index===96 ? 0x532d : pitchWord(index);
    }
    if (!f.sonic1 && !f.hold) {
      f.bend=0;
      restartMod(f);
    }
    frequency(t,write);
    key(t,true,write);
    if(f.sonic1) return;
  } else if (f.gate && !--f.gate) {
    if (!f.sonic1 || !f.hold) key(t,false,write);
    return;
  }
  // 68000 modulation calls FMUpdateFreq directly, bypassing the rest check.
  if ((f.sonic1 || (f.key && f.pitch)) && advanceMod(f)) frequency(t,write,true);
}
