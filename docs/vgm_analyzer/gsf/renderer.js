// SPDX-License-Identifier: BSD-3-Clause
import {assembleTwoSf} from '../../synth-nitro-ds/2sf_source.js';
import {parseScspSsfTime} from '../../synth-scsp/ssf_source.js';
import {instantiateSkyEmu, SKYEMU_SAMPLE_RATE as RATE} from '../../synth-nitro-ds/nds-skyemu-wasm.js';

export async function openGsfRenderer(path, files, module) {
  const entries = Array.isArray(files) && files.map(({path,file}) => ({
    path, size:file.size, arrayBuffer:() => file.arrayBuffer(),
  }));
  const {rom,tags} = entries ? await assembleTwoSf(path, entries, {gsf:true}) : files;
  if (!module) {
    const response = await fetch(new URL('./skyemu-gsf.wasm?v=apu-wave-1', import.meta.url));
    if (!response.ok) throw new Error('Could not load the GBA audio renderer.');
    module = await WebAssembly.compile(await response.arrayBuffer());
  }
  const core = instantiateSkyEmu(module);
  const image = core.malloc(rom.length);
  const output = core.malloc(2048 * 4);
  const peakBuffer = core.malloc(12 * Float32Array.BYTES_PER_ELEMENT);
  if (!image || !output || !peakBuffer) throw new Error('Could not allocate GBA cartridge and audio buffers.');
  new Uint8Array(core.memory.buffer, image, rom.length).set(rom);
  if (!core.gsf_open(image, rom.length)) throw new Error('Could not boot this GSF cartridge.');
  const length = parseScspSsfTime(tags.get('length')) || 180;
  const fade = parseScspSsfTime(tags.get('fade')) ?? 0;
  const fadeStart = Math.round(length * RATE);
  const totalFrames = Math.round(Math.min(3600, length + fade) * RATE);
  let frame = 0, waveBuffer = 0, stateBuffer = 0;
  function render(frames, muteMask, peaks = 0, waves = 0) {
    if (core.gsf_render(output, frames, muteMask, peaks, waves) !== frames) throw new Error('GBA driver failed to produce audio.');
    frame += frames;
  }
  return {
    totalFrames,
    setMix(direct,apu) { core.gsf_set_mix(direct,apu); },
    skip(frames, muteMask = 0) {
      const target = Math.min(totalFrames, frame + frames);
      while (frame < target) render(Math.min(2048, target - frame), muteMask);
      return {frame};
    },
    process(muteMask = 0, limit = 2048, observe = true, captureWaves = false, captureRegisters = false) {
      const start = frame;
      const frames = Math.min(limit, 2048, totalFrames - frame);
      if (captureWaves && !waveBuffer) {
        waveBuffer = core.malloc(2048 * 2);
        if (!waveBuffer) throw new Error('Could not allocate GBA waveform buffer.');
      }
      render(frames, muteMask, observe ? peakBuffer : 0, captureWaves ? waveBuffer : 0);
      const pcm = new Int16Array(core.memory.buffer, output, frames * 2);
      const left = new Float32Array(frames), right = new Float32Array(frames);
      for (let i = 0; i < frames; ++i) {
        const gain = start+i < fadeStart ? 1 : (totalFrames-start-i-1)/Math.max(1,totalFrames-fadeStart-1);
        left[i] = pcm[2*i] * gain / 32768;
        right[i] = pcm[2*i+1] * gain / 32768;
      }
      const levels = observe ? new Float32Array(core.memory.buffer,peakBuffer,12).slice() : null;
      const waves = captureWaves ? new Int8Array(core.memory.buffer,waveBuffer,frames*2).slice() : null;
      let registers = null, waveRam = null, mp2k = null;
      if (captureRegisters) {
        stateBuffer ||= core.malloc(25+12*75+16);
        if (!stateBuffer) throw new Error('Could not allocate GBA register snapshot.');
        core.gsf_sound_state(stateBuffer);
        const count=core.gsf_mp2k_voice_state(stateBuffer+25);
        if (count) mp2k=new Uint8Array(core.memory.buffer,stateBuffer+25,count*75).slice();
        const wavePtr=stateBuffer+25+12*75;
        core.gsf_wave_ram(wavePtr);
        waveRam=new Uint8Array(core.memory.buffer,wavePtr,16).slice();
        registers = new Uint8Array(core.memory.buffer,stateBuffer,25).slice();
      }
      return {left,right,levels,waves,registers,waveRam,mp2k,ended:frame === totalFrames};
    },
  };
}
