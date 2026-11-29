// SPDX-License-Identifier: BSD-3-Clause
// Adapted from libvgm emu/cores/c352.c, copyright R. Belmont and superctr.
// Redistribution and use in source and binary forms, with or without
// modification, are permitted provided that the following conditions are met:
// 1. Redistributions of source code must retain the above copyright notice,
//    this list of conditions and the following disclaimer.
// 2. Redistributions in binary form must reproduce the above copyright notice,
//    this list of conditions and the following disclaimer in the documentation
//    and/or other materials provided with the distribution.
// 3. Neither the name of the copyright holder nor the names of its contributors
//    may be used to endorse or promote products derived from this software
//    without specific prior written permission.
// THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
// AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
// IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
// ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE
// LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
// CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
// SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
// INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
// CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
// ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
// POSSIBILITY OF SUCH DAMAGE.
const muLaw = new Int16Array(256);
for (let i=0, level=0; i<128; i++) {
  muLaw[i] = level << 5;
  muLaw[128+i] = ~muLaw[i] & ~31;
  level += i<16 ? 1 : i<24 ? 2 : i<48 ? 4 : i<100 ? 8 : 16;
}

const BUSY=0x8000, KEY_ON=0x4000, KEY_OFF=0x2000, LOOP_HISTORY=0x800;
const DIR=64, LINK=32, NOISE=16, MULAW=8, FILTER_OFF=4, LOOP=2, REVERSE=1;

export function createC352Playback(rawClock, divider) {
  const clock=rawClock & 0x3fffffff;
  if (!clock || !divider) throw new Error('Invalid C352 clock or divider');
  const rearEnabled=!(rawClock & 0x80000000);
  const voices=Array.from({length:32},()=>({
    regs:new Uint16Array(8), volume:new Uint8Array(4), position:0, counter:0, previous:0, sample:0,
  }));
  const muted=new Uint8Array(32);
  let rom=new Uint8Array(), mask=0, noise=0x1234;

  function writeRegister(address,value) {
    if (address<256) {
      voices[address>>3].regs[address&7]=value;
      return;
    }
    if (address!==0x202) return;
    for (const v of voices) {
      const r=v.regs;
      if (r[3]&KEY_ON) {
        v.position=((r[4]<<16)|r[5])&0xffffff;
        v.counter=65535; v.previous=v.sample=0; v.volume.fill(0);
        r[3]=(r[3]&~(KEY_ON|LOOP_HISTORY))|BUSY;
      }
      if (r[3]&KEY_OFF) {
        r[3]&=~(KEY_OFF|BUSY);
        v.counter=65535;
      }
    }
  }

  function sampleAt(address,flags) {
    const byte=rom[address&mask] ?? 0;
    return flags&MULAW ? muLaw[byte] : (byte<<24)>>16;
  }

  function fetchSample(v) {
    const r=v.regs, flags=r[3], pos=v.position&65535;
    v.previous=v.sample;
    if (flags&NOISE) {
      noise=(noise>>>1) ^ (noise&1 ? 0xfff6 : 0);
      v.sample=(noise<<16)>>16;
      return;
    }
    v.sample=sampleAt(v.position,flags);
    if ((flags&(LOOP|REVERSE))===(LOOP|REVERSE)) {
      if ((flags&DIR) && pos===r[7]) r[3]&=~DIR;
      else if (!(flags&DIR) && pos===r[6]) r[3]|=DIR;
      v.position+=r[3]&DIR ? -1 : 1;
    } else if (pos===r[6]) {
      if (flags&LOOP) {
        v.position=((flags&LINK ? r[5]<<16 : v.position&0xff0000)|r[7])&0xffffff;
        r[3]|=LOOP_HISTORY;
      } else {
        r[3]=(flags|KEY_OFF)&~BUSY;
        v.sample=0;
      }
    } else v.position+=flags&REVERSE ? -1 : 1;
  }

  function processFrames(frames) {
    const left=new Float32Array(frames), right=new Float32Array(frames);
    for (let frame=0;frame<frames;frame++) {
      let l=0, r=0;
      for (let ch=0;ch<32;ch++) {
        const v=voices[ch], regs=v.regs, flags=regs[3];
        if (!(flags&BUSY)) continue;
        const next=v.counter+regs[2];
        if (next&65536) fetchSample(v);
        if ((v.counter^next)&0x18000) {
          for (let side=0;side<4;side++) {
            const target=(regs[side>>1]>>(side&1 ? 0 : 8))&255;
            v.volume[side]+=Math.sign(target-v.volume[side]);
          }
        }
        v.counter=next&65535;
        if (muted[ch]) continue;
        const s=flags&FILTER_OFF ? v.sample : v.previous+Math.floor((v.sample-v.previous)*v.counter/65536);
        const rs=flags&0x80 ? -s : s;
        l+=((flags&0x100 ? -s : s)*v.volume[0])>>8;
        r+=(rs*v.volume[1])>>8;
        if (rearEnabled) {
          l+=((flags&0x200 ? -s : s)*v.volume[2])>>8;
          r+=(rs*v.volume[3])>>8;
        }
      }
      left[frame]=l/(8*32768); right[frame]=r/(8*32768);
    }
    return {left,right};
  }
  function loadSampleMemory(data,offset,size) {
    size=Math.min(size,0x1000000);
    if (rom.length!==size) {
      rom=new Uint8Array(size).fill(255);
      mask=size ? 2**Math.ceil(Math.log2(size))-1 : 0;
    }
    if (offset<size) rom.set(data.subarray(0,size-offset),offset);
  }
  // An independent inspection core only needs addresses and BUSY/DIR flags.
  // Jump across runs of ROM bytes, using the playback transition at boundaries.
  function advanceInspection(frames) {
    for (const v of voices) {
      const r=v.regs;
      if (!(r[3]&BUSY)) continue;
      const ticks=v.counter+frames*r[2];
      v.counter=ticks%65536;
      if (r[3]&NOISE) continue;
      let steps=Math.floor(ticks/65536);
      while (steps && (r[3]&BUSY)) {
        const pingPong=(r[3]&(LOOP|REVERSE))===(LOOP|REVERSE);
        const backward=Boolean(r[3]&(pingPong ? DIR : REVERSE));
        const boundary=pingPong && backward ? r[7] : r[6];
        const distance=(backward ? v.position-boundary : boundary-v.position)&65535;
        const skip=Math.min(steps,distance);
        v.position+=backward ? -skip : skip;
        steps-=skip;
        if (steps) {
          fetchSample(v);
          steps--;
          // At a forward loop jump the next complete cycles end in the same state.
          if ((r[3]&(LOOP|REVERSE))===LOOP) steps%=((r[6]-r[7])&65535)+1;
          if (pingPong && r[6]!==r[7]) steps%=2*((r[6]-r[7])&65535);
        }
      }
    }
  }
  function clearSampleMemory(){rom=new Uint8Array(); mask=0;}
  return {inspection:{voices,sampleAt,advance:advanceInspection,rearEnabled,get hasRom(){return rom.length>0;}},c352Target:{writeRegister,loadSampleMemory},processFrames,sampleRate:()=>clock/(divider*4),
    reset(){ for(const v of voices){v.regs.fill(0);v.volume.fill(0);v.position=v.counter=v.previous=v.sample=0;} noise=0x1234; },
    setChannelMuted(ch,value){
      if (!Number.isInteger(ch)||ch<0||ch>=32) throw new RangeError('Invalid C352 channel');
      muted[ch]=Boolean(value);
    },clearSampleMemory,dispose:clearSampleMemory};
}
