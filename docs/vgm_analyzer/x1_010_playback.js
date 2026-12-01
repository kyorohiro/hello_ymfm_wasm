// SPDX-License-Identifier: BSD-3-Clause
// Adapted from MAME src/devices/sound/x1_010.cpp, copyright Luca Elia (rewrite by Manbow-J).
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
export function createX1010Playback(clock) {
  const ram=new Uint8Array(0x2000);
  const phase=new Uint32Array(16), envelope=new Uint32Array(16), muted=new Uint8Array(16);
  let rom=new Int8Array();
  const scale=546/(32768*256);

  function writeRegister(address,value) {
    if(address>=ram.length)return;
    if(address<128 && !(address&7) && !(ram[address]&1) && (value&1)) {
      phase[address>>3]=0;envelope[address>>3]=0;
    }
    ram[address]=value;
  }
  function loadSampleMemory(data,offset,size) {
    // The sample window is 20 bits. VGM ROM blocks can fill it incrementally.
    const length=Math.min(size,0x100000);
    if(rom.length!==length)rom=new Int8Array(length);
    if(offset<length)rom.set(data.subarray(0,length-offset),offset);
  }
  function processFrames(frames) {
    const left=new Float32Array(frames),right=new Float32Array(frames);
    for(let ch=0;ch<16;ch++) {
      const base=8*ch,status=ram[base];
      if(!(status&1))continue;
      const wave=Boolean(status&2),divide=status>>>7;
      const start=ram[base+4]<<12,end=(256-ram[base+5])<<12;
      const waveBase=0x1000+(ram[base+1]<<7),envBase=ram[base+5]<<7;
      const pitch=(ram[base+2]+256*ram[base+3])>>divide;
      // Same zero-frequency fallback as MAME's PCM path (Meta Fox).
      const step=wave?pitch:((ram[base+2]>>divide)||4);
      let pos=phase[ch],env=envelope[ch];
      for(let i=0;i<frames;i++) {
        let value,volume;
        if(wave) {
          if((status&4) && (env>>>10)>=128){ram[base]&=0xfe;break;}
          value=(ram[waveBase+((pos>>>10)&127)]<<24)>>24;
          volume=ram[envBase+((env>>>10)&127)] ?? 0;
          env+=ram[base+4];
        } else {
          const address=start+(pos>>>4);
          if(address>=end){ram[base]&=0xfe;break;}
          value=rom[address] ?? 0;
          volume=ram[base+1];
        }
        pos+=step;
        if(!muted[ch]){
          left[i]+=value*(volume>>>4)*scale;
          right[i]+=value*(volume&15)*scale;
        }
      }
      phase[ch]=pos;envelope[ch]=env;
    }
    return {left,right};
  }
  function clearSampleMemory(){rom=new Int8Array();}
  return {x1010Target:{writeRegister,loadSampleMemory},processFrames,sampleRate:()=>clock/512,
    reset(){ram.fill(0);phase.fill(0);envelope.fill(0);},clearSampleMemory,dispose:clearSampleMemory,
    setChannelMuted(ch,value){
      if(!Number.isInteger(ch)||ch<0||ch>=16)throw new RangeError('Invalid X1-010 channel');
      muted[ch]=Boolean(value);
    }};
}
