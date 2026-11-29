// SPDX-License-Identifier: BSD-3-Clause
// PCM decoder and reverb model adapted from MAME's
// src/devices/sound/k054539.cpp, copyright Olivier Galibert.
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
const attenuation = Float64Array.from({length:256}, (_,i) => 10 ** (-36*i/1280) / 4);
const panGain = Float64Array.from({length:15}, (_,i) => Math.sqrt(i/14));
const delta = [0,1,2,4,8,16,32,64,0,-64,-32,-16,-8,-4,-2,-1];
const addrMask = 0xffffff;
const reverbMask = 0x1fff;

export function createK054539Playback(clock, flags) {
  const regs = new Uint8Array(0x230), latch = new Uint8Array(256);
  const ram = new Uint8Array(0x8000), reverb = new Int16Array(ram.buffer);
  const muted = new Uint8Array(8);
  let voices, rom = new Uint8Array(), romMask = 0, cursor, ramPointer;

  function reset() {
    regs.fill(0); latch.fill(0); ram.fill(0);
    cursor = ramPointer = 0;
    voices = Array.from({length:8}, () => ({pos:0, fraction:0, value:0}));
  }
  reset();

  function writeRegister(reg, value) {
    if (reg >= regs.length) return;
    const latched = (flags & 4) && (regs[0x22f] & 1);
    if (latched && reg < 256 && (reg & 31) >= 12 && (reg & 31) <= 14) {
      latch[reg] = value;
      return;
    }
    if (reg === 0x214) {
      if (latched) {
        for (let ch=0; ch<8; ch++) {
          const start = ch*32+12;
          if (value & (1<<ch)) regs.set(latch.subarray(start,start+3),start);
        }
      }
      if (!(regs[0x22f] & 128)) regs[0x22c] |= value;
    } else if (reg === 0x215 && !(regs[0x22f] & 128)) {
      regs[0x22c] &= ~value;
    } else if (reg === 0x22d) {
      if (regs[0x22e] === 128) ram[(ramPointer & 0x3fff) | ((ramPointer & 0x10000)>>2)] = value;
      ramPointer = (ramPointer+1) & 0x1ffff;
    } else if (reg === 0x22e) {
      ramPointer = 0;
    }
    regs[reg] = value;
  }

  function loadSampleMemory(data, offset, size) {
    if (size > addrMask+1 || offset > size || data.length > size-offset) throw new RangeError('Invalid K054539 ROM range');
    if (rom.length !== size) {
      rom = new Uint8Array(size).fill(255);
      romMask = 2 ** Math.ceil(Math.log2(Math.max(size,1))) - 1;
    }
    rom.set(data,offset);
  }
  const read24 = r => regs[r] | (regs[r+1]<<8) | (regs[r+2]<<16);
  const readByte = addr => rom[addr & romMask] ?? 255;
  function readSample(pos,format) {
    if (format === 8) return readByte(pos>>1);
    if (format === 4) return (readByte(pos) | (readByte(pos+1)<<8)) << 16 >> 16;
    return readByte(pos) << 24 >> 16;
  }

  function decode(sample,pos,packed,previous) {
    return packed ? Math.max(-32768,Math.min(32767,previous + 256*delta[pos & 1 ? sample>>4 : sample & 15])) : sample;
  }
  function preview(start,mode,limit=4096) {
    const format=mode&12, packed=format===8;
    if (!rom.length || format===12) return [];
    let pos=start*(packed?2:1),value=0;
    const step=(mode&32?-1:1)*(format===4?2:1);
    const samples=[];
    while(samples.length<limit) {
      pos+=step;
      const sample=readSample(pos,format);
      if(sample===(packed?0x88:-32768)) break;
      value=decode(sample,pos,packed,value);
      samples.push(value);
    }
    return samples;
  }
  function processFrames(frames,inspect=false) {
    const left = inspect ? null : new Float32Array(frames), right = inspect ? null : new Float32Array(frames);
    if (!rom.length || !(regs[0x22f] & 1)) return {left,right};
    // Interleave the voices and delay return so a write due within this block
    // is heard at the same instant for every host buffer size.
    for (let i=0; i<frames; i++) {
      let l = flags & 2 ? 0 : reverb[cursor], r = l;
      reverb[cursor] = 0;
      for (let ch=0; ch<8; ch++) {
        const bit = 1<<ch;
        if (!(regs[0x22c] & bit)) continue;
        const base = ch*32, mode = regs[0x200+ch*2], format = mode & 12;
        if (format === 12) { regs[0x22c] &= ~bit; continue; }
        const v = voices[ch], address = read24(base+12);
        if (address !== v.pos) { v.pos = address; v.fraction = v.value = 0; }
        const packed = format === 8, reverse = Boolean(mode & 32);
        let pos = v.pos, fraction = v.fraction;
        if (packed) {
          pos = pos*2 + (fraction>>15);
          fraction = (fraction*2) & 65535;
        }
        fraction += (reverse ? -1 : 1)*read24(base);
        const step = (reverse ? -1 : 1)*(format === 4 ? 2 : 1);
        const marker = packed ? 0x88 : -32768;
        while (fraction < 0 || fraction >= 65536) {
          fraction += reverse ? 65536 : -65536;
          pos += step;
          let sample = readSample(pos,format);
          if (sample === marker && (regs[0x201+ch*2] & 1)) {
            pos = read24(base+8)*(packed ? 2 : 1);
            sample = readSample(pos,format);
          }
          if (sample === marker) {
            if (!(regs[0x22f] & 128)) regs[0x22c] &= ~bit;
            v.value = 0;
            fraction &= 65535;
            break;
          }
          v.value = decode(sample,pos,packed,v.value);
        }
        v.fraction = packed ? (fraction>>1) | ((pos & 1)<<15) : fraction;
        v.pos = (packed ? pos>>1 : pos) & addrMask;
        if (!(regs[0x22f] & 128)) {
          regs[base+12] = v.pos;
          regs[base+13] = v.pos>>8;
          regs[base+14] = v.pos>>16;
        }
        if (inspect || muted[ch]) continue;
        const panReg = regs[base+5];
        const pan = panReg>=0x81 && panReg<=0x8f ? panReg-0x81 : panReg>=0x11 && panReg<=0x1f ? panReg-0x11 : 7;
        const vol = regs[base+3], dry = v.value * attenuation[vol];
        l += dry*panGain[pan]; r += dry*panGain[14-pan];
        const delay = (regs[base+6] | (regs[base+7]<<8)) >> 3;
        reverb[(2*cursor+delay) & reverbMask] += Math.trunc(v.value*attenuation[Math.min(255,vol+regs[base+4])]/2);
      }
      if (inspect) continue;
      left[i] = (flags & 1 ? r : l)/32768;
      right[i] = (flags & 1 ? l : r)/32768;
      cursor = (cursor+1) & reverbMask;
    }
    return {left,right};
  }
  return {
    inspection:{regs,read24,preview,advance:frames=>processFrames(frames,true)},
    k054539Target:{writeRegister,loadSampleMemory}, reset, processFrames,
    // Older VGM logs (including X-Men and Salamander 2) store the 48 kHz
    // output rate in the clock field instead of the 18.432 MHz input clock.
    sampleRate:() => clock === 48000 ? 48000 : clock/384,
    clearSampleMemory(){rom = new Uint8Array();},
    dispose(){rom = new Uint8Array();},
    setChannelMuted(ch,value) {
      if (!Number.isInteger(ch) || ch<0 || ch>=8) throw new RangeError('Invalid K054539 channel');
      muted[ch] = Boolean(value);
    },
  };
}
