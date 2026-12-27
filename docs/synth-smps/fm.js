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
  song.offset(song.voice);
  return song.bytes.subarray(offset,offset+25);
}

function restartMod(f) {
  if (!f.mod || !f.enabled) return;
  const [,delay,speed,delta,steps] = f.mod;
  f.delay=delay;
  f.speed=speed;
  f.delta=signed(delta);
  f.steps=steps>>1;
  if (!f.hold) f.bend=0;
}

function output(t,base,value,write) {
  write(base+t.fm.channel%3,value&255,t.fm.channel>=3 ? 1 : 0);
}
function levels(t,write) {
  const f=t.fm;
  if (!f.voice) return;
  // Register order is OP1, OP3, OP2, OP4. Only output slots follow volume.
  const algorithm=f.voice[0]&7;
  const mask=algorithm<4 ? 8 : algorithm===4 ? 12 : algorithm===7 ? 15 : 14;
  for(let slot=0;slot<4;slot++)
    output(t,0x40+4*slot,f.voice[21+slot]+((mask>>slot)&1)*f.volume,write);
}
function frequency(t,write) {
  const f=t.fm;
  const value=(f.pitch+f.detune+f.bend)&65535;
  output(t,0xa4,value>>8,write);
  output(t,0xa0,value,write);
}
function key(t,on,write) {
  const f=t.fm;
  f.key=on;
  write(0x28,(on?0xf0:0)+f.channel+(f.channel>=3?1:0),0);
}
export function initFM(t) {
  if (!t.label.startsWith('FM')) return null;
  return {channel:Number(t.label.slice(2))-1,pan:0xc0,volume:t.volume,transpose:t.transpose,
    detune:0,bend:0,fill:0,gate:0,hold:false,key:false,pitch:0,enabled:false,voiceId:null};
}
export function commandFM(song,t,row,write) {
  const f=t.fm;
  const {op,raw}=row, arg=raw[1];
  switch(op) {
    case 0xe0: f.pan=(f.pan&0x37)|arg; output(t,0xb4,f.pan,write); break;
    case 0xe1: f.detune=signed(arg); break;
    case 0xe6: f.volume=(f.volume+arg)&255; levels(t,write); break;
    case 0xe7: f.hold=true; break;
    case 0xe8: f.fill=f.gate=arg; break;
    case 0xe9: f.transpose=signed(f.transpose+arg); break;
    case 0xef: {
      f.voice=readVoice(song,arg);
      f.voiceId=arg;
      output(t,0xb0,f.voice[0],write);
      let index=1;
      for(const base of [0x30,0x50,0x60,0x70,0x80])
        for(let slot=0;slot<4;slot++) output(t,base+slot*4,f.voice[index++],write);
      output(t,0xb4,f.pan,write);
      levels(t,write);
      break;
    }
    case 0xf0: f.enabled=true; f.mod=raw; restartMod(f); break;
    case 0xf1: f.enabled=true; break;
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
    if (t.event == null || t.event===0x80) {
      f.pitch=0;
      return;
    }
    f.pitch=pitchWord((t.event-128+f.transpose)&127);
    if (!f.hold) {
      f.gate=f.fill;
      f.bend=0;
      restartMod(f);
    }
    frequency(t,write);
    if (!f.hold) key(t,true,write);
  } else if (f.gate && !--f.gate) {
    key(t,false,write);
    return;
  }
  if (!f.key || !f.pitch || !f.enabled || !f.mod) return;
  if (f.delay) { f.delay--; return; }
  f.speed=(f.speed-1)&255;
  if (f.speed) return;
  f.speed=f.mod[2];
  if (!f.steps) {
    f.steps=f.mod[4];
    f.delta=signed(-f.delta);
    return;
  }
  f.steps--;
  f.bend=(f.bend+f.delta)<<16>>16;
  frequency(t,write);
}
