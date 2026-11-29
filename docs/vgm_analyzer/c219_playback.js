// SPDX-License-Identifier: BSD-3-Clause
// Adapted from libvgm emu/cores/c219.c, copyright R. Belmont, superctr and Valley Bell.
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
const bankRegisters = [0x1f7,0x1f1,0x1f3,0x1f5];
const muLaw = new Int16Array(256);
for (let i=0, level=0; i<128; i++) {
  muLaw[i] = level << 5;
  muLaw[128+i] = ~muLaw[i] & ~31;
  level += i<16 ? 1 : i<24 ? 2 : i<48 ? 4 : i<100 ? 8 : 16;
}

export function c219SampleRate(clock) {
  const crystal = clock === 44100 ? 25056500 : clock < 1000000 ? clock*576 : clock;
  return crystal/288;
}

export function createC219State() {
  const registers = new Uint8Array(512);
  const voices = Array.from({length:16},()=>({playing:false}));
  const word = addr => (registers[addr]<<8) | registers[addr+1];
  let rom = new Uint8Array();
  let romMask = 0;

  function writeRegister(addr,value) {
    addr &= 511;
    if (addr>=0x1f8 && (addr&1)) addr -= 8;
    registers[addr] = value;
    if (addr>=256 || (addr&15)!==5) return;
    const voice = voices[addr>>4];
    voice.playing = Boolean(value&128);
    if (voice.playing) Object.assign(voice,{
      start:2*word(addr+1), position:2*word(addr+1), end:2*word(addr+3), loop:2*word(addr+5),
      fraction:65535, previous:0, sample:0,
    });
  }

  function loadSampleMemory(bytes,offset,declaredSize) {
    const size = Math.min(declaredSize,0x2000000); // 8-bit bank register, 128 KiB banks
    if (size !== rom.length) {
      rom = new Uint8Array(size).fill(255);
      romMask = size ? 2 ** Math.ceil(Math.log2(size))-1 : 0;
    }
    // VGM stores each pair in the opposite order to the chip's byte stream.
    const length = Math.min(bytes.length,size-offset);
    for (let i=0; i+1<length; i+=2) {
      rom[offset+i] = bytes[i+1];
      rom[offset+i+1] = bytes[i];
    }
  }

  function bankFor(ch) {return registers[bankRegisters[ch>>2]];}
  function baseAddress(bank,position) {return (bank<<17)|position;}
  function sampleAt(address,mode) {
    const byte = rom[address & romMask] ?? 0;
    return mode&1 ? muLaw[byte] : (byte<<24)>>16;
  }
  return {regs:registers,voices,word,bankFor,baseAddress,sampleAt,writeRegister,loadSampleMemory,
    get hasRom() {return rom.length>0;},
    clearSampleMemory() {rom=new Uint8Array(); romMask=0;}
  };
}

export function createC219Playback(clock) {
  const {regs:registers,voices,word,bankFor,baseAddress,sampleAt,writeRegister,loadSampleMemory,clearSampleMemory} = createC219State();
  const muted = new Uint8Array(16);
  let random = 0x1234;

  function processFrames(frames) {
    const left = new Float32Array(frames), right = new Float32Array(frames);
    // Frame order matters because all noise voices share one shift register.
    for (let i=0; i<frames; i++) {
      let l=0, r=0;
      for (let ch=0; ch<16; ch++) {
        const voice=voices[ch];
        if (!voice.playing) continue;
        const reg=ch*16, mode=registers[reg+5];
        voice.fraction += word(reg+2);
        if (voice.fraction>=65536) {
          voice.fraction -= 65536;
          voice.previous = voice.sample;
          if (mode&4) {
            random = (random>>>1) ^ (random&1 ? 0xfff6 : 0);
            voice.sample = (random<<16)>>16;
          } else {
            voice.sample = sampleAt(baseAddress(bankFor(ch),voice.position),mode);
            voice.position++;
            if (voice.position===voice.end) {
              if (mode&16) voice.position=voice.loop;
              else { voice.playing=false; voice.sample=0; }
            }
          }
        }
        if (muted[ch]) continue;
        let sample=voice.previous+Math.floor((voice.sample-voice.previous)*voice.fraction/65536);
        if (mode&64) sample=-sample;
        l += (mode&8 ? -sample : sample)*registers[reg+1];
        r += sample*registers[reg];
      }
      left[i]=(l>>9)/32768;
      right[i]=(r>>9)/32768;
    }
    return {left,right};
  }
  return {
    c140Target:{writeRegister,loadSampleMemory}, processFrames, sampleRate:()=>c219SampleRate(clock),
    reset(){ registers.fill(0); random=0x1234; for (const voice of voices) voice.playing=false; },
    setChannelMuted(ch,value){
      if (!Number.isInteger(ch) || ch<0 || ch>=16) throw new RangeError('Invalid C219 channel');
      muted[ch]=Boolean(value);
    },
    clearSampleMemory, dispose:clearSampleMemory,
  };
}
