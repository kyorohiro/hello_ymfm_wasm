// SPDX-License-Identifier: BSD-3-Clause
// Voice timing, pan coefficients and KADPCM semantics adapted from MAME's
// src/devices/sound/k053260.cpp, copyright Ernesto Corvi and Alex W. Jackson.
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
const panGain = [[0,0],[127,0],[116,52],[104,73],[90,90],[73,104],[52,116],[0,127]];
const delta = [0,1,2,4,8,16,32,64,-128,-64,-32,-16,-8,-4,-2,-1];

export function createK053260Playback(clock) {
  const regs = new Uint8Array(64);
  const muted = new Uint8Array(4);
  let voices, rom = new Uint8Array();
  function reset() {
    regs.fill(0);
    voices = Array.from({length:4}, () => ({playing:false, position:0, counter:0, output:0}));
  }
  reset();
  function writeRegister(address, value) {
    address &= 63;
    if (address === 0x28) {
      voices.forEach((voice,ch) => {
        const bit = 1 << ch;
        if (!(value & bit)) voice.playing = false;
        else if (!(regs[address] & bit)) {
          voice.playing = true;
          voice.position = (regs[0x2a] >> (4 + ch)) & 1;
          voice.counter = 4096 - 64;
          voice.output = 0;
        }
      });
    }
    regs[address] = value;
  }
  function loadSampleMemory(data, offset, size) {
    // Real logs may declare padded 4 MiB images. Only 21 address bits reach the chip.
    const capacity = Math.min(size, 0x200000);
    if (rom.length !== capacity) rom = new Uint8Array(capacity).fill(0xff);
    if (offset < capacity) rom.set(data.subarray(0, capacity-offset), offset);
  }
  function settings(ch) {
    const reg = 8 + 8*ch, bit = 1 << ch;
    const period = 4096 - (regs[reg] | ((regs[reg+1] & 15) << 8));
    const length = regs[reg+2] | (regs[reg+3] << 8);
    const start = regs[reg+4] | (regs[reg+5] << 8) | ((regs[reg+6] & 31) << 16);
    const packed = Boolean(regs[0x2a] & (bit << 4));
    const direction = regs[0x28] & (bit << 4) ? -1 : 1;
    const pan = (regs[0x2c + (ch >> 1)] >> ((ch & 1)*3)) & 7;
    const volume = regs[reg+7] & 127;
    return {period,length,start,packed,direction,pan,volume,loop:Boolean(regs[0x2a]&bit)};
  }
  function decode(start,direction,packed,position,previous) {
    const byte = rom[(start+direction*(position >> Number(packed))) & 0x1fffff] ?? 0xff;
    const sample = packed ? previous+delta[position&1 ? byte>>4 : byte&15] : byte;
    return (sample << 24) >> 24;
  }
  // The inspector tracks key edges and natural ends without rendering audio.
  function advanceInspection(frames) {
    if (!frames || !(regs[0x2f]&2)) return;
    voices.forEach((voice,ch)=>{
      if (!voice.playing) return;
      const {period,length,packed,loop}=settings(ch);
      const counter=voice.counter+64*frames;
      const steps=counter<4096 ? 0 : 1+Math.floor((counter-4096)/period);
      voice.counter=counter-steps*period;
      if (!steps) return;
      const limit=(length+1)*(packed?2:1);
      const untilEnd=Math.max(1,limit-voice.position);
      if (steps<untilEnd) voice.position+=steps;
      else if (loop) voice.position=(steps-untilEnd)%limit;
      else voice.playing=false;
    });
  }
  function processFrames(frames) {
    const left = new Float32Array(frames), right = new Float32Array(frames);
    if (!(regs[0x2f] & 2)) return {left,right};
    for (const [ch, voice] of voices.entries()) {
      if (!voice.playing) continue;
      const {period,length,start,packed,direction,pan,volume,loop} = settings(ch);
      const [l,r] = panGain[pan];
      for (let i = 0; i < frames; i++) {
        voice.counter += 64;
        while (voice.counter >= 4096) {
          voice.counter -= period;
          const offset = ++voice.position >> Number(packed);
          if (offset > length) {
            if (!loop) { voice.playing = false; break; }
            voice.position = voice.output = 0;
          }
          voice.output = decode(start,direction,packed,voice.position,voice.output);
        }
        if (!voice.playing) break;
        if (muted[ch]) continue;
        left[i] += (voice.output * volume * l) >> 6;
        right[i] += (voice.output * volume * r) >> 6;
      }
    }
    for (const side of [left,right]) {
      for (let i=0; i<frames; i++) side[i] = Math.max(-32768,Math.min(32767,side[i])) / 32768;
    }
    return {left,right};
  }
  return {
    inspection:{settings,decode,advance:advanceInspection,get voices(){return voices;},get hasRom(){return rom.length>0;}},
    k053260Target:{writeRegister,loadSampleMemory}, processFrames, reset,
    sampleRate:() => clock/64, dispose(){rom = new Uint8Array();},
    clearSampleMemory(){rom = new Uint8Array();},
    setChannelMuted(ch,value) {
      if (!Number.isInteger(ch) || ch<0 || ch>=4) throw new RangeError('Invalid K053260 channel');
      muted[ch] = Boolean(value);
    },
  };
}
