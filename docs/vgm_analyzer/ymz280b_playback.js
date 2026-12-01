// SPDX-License-Identifier: BSD-3-Clause
// Adapted from MAME src/devices/sound/ymz280b.cpp, copyright Aaron Giles.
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
const stepScale = [230,230,230,230,307,409,512,614];

function nextSample(v,rom) {
  if (!v.playing) return Math.trunc(v.current*15/16);
  const byte = v.position >>> 1;
  const low = rom[byte] ?? 0;
  let sample;
  if (v.mode === 1) {
    const n = v.position & 1 ? low & 15 : low >> 4;
    const delta = Math.trunc(v.step*((n & 7)*2+1)/8);
    v.signal = Math.max(-32768,Math.min(32767,v.signal+(n & 8 ? -delta : delta)));
    v.step = Math.max(127,Math.min(0x6000,(v.step*stepScale[n & 7])>>8));
    sample = v.signal;
    v.position++;
    if (v.position === v.addresses[1]) {
      v.loopSignal = v.signal;
      v.loopStep = v.step;
    }
  } else if (v.mode === 2) {
    sample = (low<<24)>>16;
    v.position += 2;
  } else {
    sample = (((rom[byte+1] ?? 0)<<24) | (low<<16)) >> 16;
    v.position += 4;
  }
  if (v.loop && v.position >= v.addresses[2]) {
    v.position = v.addresses[1];
    v.signal = v.loopSignal;
    v.step = v.loopStep;
  }
  if (v.position >= v.addresses[3]) v.playing = false;
  return sample;
}

export function createYmz280bSampleReader(v,rom) {
  const [start,,,end] = v.addresses;
  if (!v.mode || start>=end || end>rom.length*2) return null;
  const voice = {...v, playing:true, position:start, signal:0, step:127, loop:false};
  const count = Math.ceil((end-start)/(1 << (v.mode-1)));
  return {count, read:()=>nextSample(voice,rom)/32768};
}

export function createYmz280bPlayback(clock) {
  const muted = new Uint8Array(8);
  let voices, enabled, memoryEnabled, memoryAddress, rom = new Uint8Array();
  function reset() {
    voices = Array.from({length:8}, () => ({
      addresses:new Uint32Array(4), pitch:0, level:0, pan:0, mode:0, loop:false,
      key:false, playing:false, position:0, phase:512, previous:0, current:0,
      signal:0, step:127, loopSignal:0, loopStep:127
    }));
    enabled = memoryEnabled = false;
    memoryAddress = 0;
  }
  reset();

  function writeRegister(reg, data) {
    if (reg === 0xff) {
      const enable = Boolean(data & 128);
      if (enable !== enabled) {
        for (const v of voices) v.playing = enable && v.key && v.loop;
      }
      enabled = enable;
      memoryEnabled = Boolean(data & 64);
    } else if (reg >= 0x84 && reg <= 0x86) {
      const shift = (0x86-reg)*8;
      memoryAddress = (memoryAddress & ~(255<<shift)) | (data<<shift);
    } else if (reg === 0x87 && memoryEnabled) {
      const address = memoryAddress;
      if (address < rom.length) rom[address] = data;
      memoryAddress = (memoryAddress+1) & 0xffffff;
      if (address < rom.length) return address;
    } else if (reg < 0x80) {
      const v = voices[(reg >> 2) & 7];
      const field = reg & 3;
      if (reg >= 0x20) {
        // Store nibble addresses so ADPCM can advance one nibble per sample.
        const shift = (3-(reg>>5))*8+1;
        v.addresses[field] = (v.addresses[field] & ~(255<<shift)) | (data<<shift);
      } else if (field === 0) v.pitch = (v.pitch & 256) | data;
      else if (field === 2) v.level = data;
      else if (field === 3) v.pan = data & 15;
      else {
        v.pitch = (v.pitch & 255) | ((data & 1)<<8);
        v.loop = Boolean(data & 16);
        const mode = (data>>5) & 3;
        if (mode) v.mode = mode;
        const key = Boolean(mode && (data & 128));
        if (key && !v.key && enabled) {
          v.playing = true;
          v.position = v.addresses[0];
          v.signal = v.loopSignal = 0;
          v.step = v.loopStep = 127;
          v.phase = 512;
        } else if (!key) v.playing = false;
        v.key = key;
      }
    }
  }

  // The monitor needs the address counter and natural end, but no audio buffers.
  function advanceInspection(frames) {
    if (!frames) return;
    for (const v of voices) {
      if (!v.playing) continue;
      const step = 1+(v.pitch & (v.mode===1 ? 255 : 511));
      const count = Math.floor((v.phase+(frames-1)*step)/512);
      v.phase += frames*step-count*512;
      if (!count) continue;
      const stride = 1 << (v.mode-1);
      const [,loopStart,loopEnd,end] = v.addresses;
      const looping = v.loop && loopEnd <= end && loopStart < end;
      const untilBoundary = Math.max(1,Math.ceil(((looping ? loopEnd : end)-v.position)/stride));
      if (count < untilBoundary) v.position += count*stride;
      else if (looping) {
        const period = Math.max(1,Math.ceil((loopEnd-loopStart)/stride));
        v.position = loopStart+((count-untilBoundary)%period)*stride;
      } else {
        v.position += untilBoundary*stride;
        v.playing = false;
      }
    }
  }

  // Decode one pass in ROM order, using the playback decoder on a private voice.
  function sampleReader(v) {
    return createYmz280bSampleReader(v,rom);
  }

  function processFrames(frames) {
    const left = new Float32Array(frames), right = new Float32Array(frames);
    for (let ch=0;ch<8;ch++) {
      const v = voices[ch];
      if (!v.playing && !v.current && !v.previous) continue;
      const gain = muted[ch] ? 0 : v.level/(32768*512);
      const l = gain*Math.min(1,(15-v.pan)/7);
      const r = gain*Math.max(0,Math.min(1,(v.pan-1)/7));
      const increment = 1+(v.pitch & (v.mode===1 ? 255 : 511));
      for (let i=0;i<frames;i++) {
        if (v.phase>=512) {
          v.phase -= 512;
          v.previous = v.current;
          v.current = nextSample(v,rom);
        }
        const value = v.previous+(v.current-v.previous)*v.phase/512;
        left[i] += value*l;
        right[i] += value*r;
        v.phase += increment;
      }
    }
    return {left,right};
  }

  function loadSampleMemory(data, offset, size) {
    if (size > 0x1000000 || offset < 0 || offset+data.length > size)
      throw new RangeError('Invalid YMZ280B ROM range');
    if (rom.length !== size) rom = new Uint8Array(size);
    rom.set(data,offset);
  }
  function clearSampleMemory() { rom = new Uint8Array(); }
  return {inspection:{get voices(){return voices;},get rom(){return rom;},advance:advanceInspection,sampleReader},
    ymz280bTarget:{writeRegister,loadSampleMemory}, processFrames, reset,
    sampleRate:()=>clock/192, clearSampleMemory, dispose:clearSampleMemory,
    setChannelMuted(ch,value) {
      if (!Number.isInteger(ch) || ch<0 || ch>=8) throw new RangeError('Invalid YMZ280B channel');
      muted[ch] = Boolean(value);
    }
  };
}
