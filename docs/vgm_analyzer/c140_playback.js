// SPDX-License-Identifier: BSD-3-Clause
// Adapted from libvgm emu/cores/c140.c (MAME), copyright R. Belmont.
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
const compressed = Int16Array.from({length:256}, (_, byte) => {
  const shift = byte & 7;
  const magnitude = Math.abs((byte << 24) >> 27) & 31;
  const sample = ((128 << shift) & 0xff00) + (magnitude << (shift ? shift + 3 : 4));
  return byte & 128 ? -sample : sample;
});

export function createC140State(banking = 0) {
  if (banking !== 0 && banking !== 1) throw new Error('Unsupported C140 banking type: '+banking);
  const capacity = banking === 0 ? 0x100000 : 0x200000;
  const regs = new Uint8Array(512);
  const voices = Array.from({length:24}, () => ({playing:false}));
  let rom = new Uint8Array();
  let romMask = 0;
  const word = address => (regs[address] << 8) | regs[address+1];

  function writeRegister(address, value) {
    address &= 511;
    regs[address] = value;
    if (address >= 384 || (address & 15) !== 5) return;
    const voice = voices[address >> 4];
    voice.playing = Boolean(value & 128);
    if (voice.playing) Object.assign(voice, {
      start:word(address+1), end:word(address+3), loop:word(address+5),
      position:0, fraction:0, previous:0, sample:0,
    });
  }

  function loadSampleMemory(bytes, offset, declaredSize) {
    const size = Math.min(capacity, declaredSize);
    if (rom.length !== size) {
      rom = new Uint8Array(size).fill(255);
      romMask = size ? 2 ** Math.ceil(Math.log2(size)) - 1 : 0;
    }
    if (offset < size) rom.set(bytes.subarray(0,size-offset),offset);
  }

  function baseAddress(bank,start) {
    const raw = (bank << 16) | start;
    return (raw & 0x7ffff) + (banking ? (raw & 0x300000) >> 1 : (raw & 0x200000) >> 2);
  }
  function sampleAt(address,mode) {
    const byte = rom[address & romMask] ?? 255;
    return mode & 8 ? compressed[byte] : ((byte << 24) >> 16);
  }
  return {regs,voices,word,baseAddress,sampleAt,writeRegister,loadSampleMemory,
    get hasRom() {return rom.length > 0;},
    clearSampleMemory() {rom = new Uint8Array();}
  };
}

export function c140SampleRate(clock) {
  // Old VGM logs store the sample rate; libvgm maps 21390 to the Namco crystal.
  const crystal = clock === 21390 ? 12288000 : clock < 1000000 ? clock * 576 : clock;
  return crystal/288;
}

export function createC140Playback(clock, banking = 0) {
  const state = createC140State(banking);
  const {regs,voices,word,baseAddress,sampleAt,writeRegister,loadSampleMemory,clearSampleMemory} = state;
  const muted = new Uint8Array(24);
  function processFrames(frames) {
    const left = new Float32Array(frames), right = new Float32Array(frames);
    for (let ch=0; ch<24; ch++) {
      const v = voices[ch], reg = ch*16, step = word(reg+2);
      if (!v.playing || !step || !state.hasRom) continue;
      const base = baseAddress(regs[reg+4],v.start);
      const mode = regs[reg+5];
      for (let i=0; i<frames; i++) {
        v.fraction += step;
        const advance = v.fraction >>> 16;
        v.fraction &= 65535;
        v.position += advance;
        if (v.position >= v.end-v.start) {
          if (!(mode & 16)) { v.playing = false; break; }
          v.position = v.loop-v.start;
        }
        if (advance) {
          v.previous = v.sample;
          v.sample = sampleAt(base+v.position,mode);
        }
        if (!muted[ch]) {
          const sample = v.previous + Math.floor((v.sample-v.previous)*v.fraction/65536);
          left[i] += ((sample * regs[reg+1]) >> 9) / 32768;
          right[i] += ((sample * regs[reg]) >> 9) / 32768;
        }
      }
    }
    return {left,right};
  }
  return {
    c140Target:{writeRegister,loadSampleMemory}, processFrames, sampleRate:() => c140SampleRate(clock),
    reset(){ regs.fill(0); for (const voice of voices) voice.playing = false; },
    setChannelMuted(ch,value){
      if (!Number.isInteger(ch) || ch<0 || ch>=24) throw new RangeError('Invalid C140 channel');
      muted[ch] = Boolean(value);
    },
    clearSampleMemory, dispose:clearSampleMemory,
  };
}
