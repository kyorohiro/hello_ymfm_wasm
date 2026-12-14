// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {vgmBytes} from '../../tetorica_src/runtime/test-support/vgm-mock.js';

import {song,trackSong} from '../../test/support/x-mdx-score.mjs';
import {mdxPlayback,prepareMdxPlayback} from './mdx-playback.js';
import {Ym2612VGM} from '../js/ym2612vgm.js';

globalThis.sampleRate = 48000;
let Processor;
globalThis.registerProcessor = (_, ctor) => { Processor = ctor; };
globalThis.AudioWorkletProcessor = class {
  port = {postMessage: message => {
    if (message.error) this.fail(Error(message.error));
    if (message.ready) this.ready();
    if (message.monitor) this.monitor = message.pcm;
  }};
  initialized = new Promise((resolve, reject) => { this.ready = resolve; this.fail = reject; });
};
await import('./song-worklet.js');
async function createProcessor(bytes = vgmBytes([0x62, 0x66]), stereoPcm8 = true, repeat) {
  const header = new Ym2612VGM(bytes).header;
  if (stereoPcm8) {
    header.okim6258Clock = (header.okim6258Clock & ~0x40000000) || 8000000;
    header.okim6258Flags = 6;
  }
  const pcmBinary = await readFile(new URL('../generated/okim6258_wasm.wasm', import.meta.url));
  const processor = new Processor({processorOptions: {
    bytes, repeat, header, pcmBinary, stereoPcm8, levels: [1, 1],
  }});
  await processor.initialized;
  return processor;
}

test('paused stereo PCM8 preview follows the displayed chip across checkpoint restore', async () => {
  const processor = await createProcessor();
  try {
    const targets = processor.player.engine.vgmTargets;
    const left = targets.okim6258, right = targets.resolveChip('okim6258', 1);
    const streams = processor.player.parser.streams;
    function preview(pan, expected) {
      processor.setPaused(true);
      assert.equal(processor.monitor.pan, pan);
      assert.deepEqual([...processor.monitor.sample], expected);
      processor.audition({sample: 'play'});
      const output = [new Float32Array(128), new Float32Array(128)];
      processor.process([], [output]);
      const audible = output.map(channel => channel.some(value => Math.abs(value) > 1e-5));
      assert.deepEqual(audible, [pan === 1, pan === 2]);
      processor.setPaused(false);
    }
    left.writeRegister(2, 1);
    right.writeRegister(2, 2);
    left.writeRegister(0, 2);
    right.writeRegister(0, 2);
    left.writeRegister(1, 0x66);
    right.writeRegister(1, 0x77);
    const saved = processor.player.saveState();
    const stream = (chipType, data) => ({chipType, register: 1, active: true, dataOffset: 0,
      dataLength: data.length, stepSize: 1, data: Uint8Array.from(data)});
    // Put the right stream first so insertion order cannot choose the preview.
    streams.set(1, stream(0x97, [0x77, 0x33]));
    streams.set(0, stream(0x17, [0x66, 0x44]));
    preview(1, [0x66, 0x44]);
    left.writeRegister(0, 1);
    preview(2, [0x77, 0x33]);
    right.writeRegister(1, 0x12);
    processor.player.loadState(saved);
    left.writeRegister(0, 1);
    preview(2, [0x77]);
  } finally {
    processor.dispose();
  }
});

test('left and right PCM8 previews play at each captured X68000 clock and divider', async () => {
  const processor = await createProcessor();
  try {
    const targets = processor.player.engine.vgmTargets;
    const chips = [targets.okim6258, targets.resolveChip('okim6258', 1)];
    // 256 bytes of non-silent ADPCM encode 512 samples at the chip clock/divider.
    const byteCount = 256;
    for (const [side, chip] of chips.entries()) {
      for (const [clock, code, divisor] of [[4000000,0,1024], [4000000,1,768],
        [8000000,0,1024], [8000000,1,768], [8000000,2,512]]) {
        for (let i = 0; i < 4; i++) chip.writeRegister(8 + i, (clock >>> (8 * i)) & 255);
        chip.writeRegister(12, code);
        chip.writeRegister(2, side + 1);
        chip.writeRegister(0, 2);
        for (let i = 0; i < byteCount; i++) chip.writeRegister(1, 0x77);
        processor.setPaused(true);
        assert.equal(processor.monitor.clock, clock);
        assert.equal(processor.monitor.divisor, divisor);
        processor.audition({sample: 'play'});
        const expectedEnd = byteCount * 2 * sampleRate * divisor / clock;
        let lastAudible = -1;
        for (let frame = 0; frame < expectedEnd + 256; frame += 128) {
          const output = [new Float32Array(128), new Float32Array(128)];
          assert(processor.process([], [output]));
          assert(output[1 - side].every(value => value === 0));
          for (const [i, value] of output[side].entries()) {
            if (Math.abs(value) > 1e-5) lastAudible = frame + i;
          }
        }
        assert(Math.abs(lastAudible + 1 - expectedEnd) <= 1,
          'Expected ' + expectedEnd + ' output frames, measured end at ' + (lastAudible + 1));
        processor.setPaused(false);
        chip.writeRegister(0, 1);
      }
    }
  } finally {
    processor.dispose();
  }
});

test('MDX rate changes during a held MSM6258 note survive pause, audition and resume', async () => {
  const length = 4096;
  const pdx = new Uint8Array(768 + length);
  const view = new DataView(pdx.buffer);
  view.setUint32(0, 768);
  view.setUint32(4, length);
  pdx.fill(0x77, 768);
  // Keep one sample held through F0 -> F4 -> F0 (eight ticks per segment).
  const tied = [0xf7, 0x80, 7];
  const mdx = song([0xf1, 0], 'KIT',
    [0xed, 0, ...tied, 0xed, 4, ...tied, 0xed, 0, ...tied, 0xf1, 0]);
  const bytes = mdxPlayback(mdx, pdx);
  const player = await createProcessor(bytes, false);
  const control = await createProcessor(bytes, false);
  function render(processor) {
    const output = [new Float32Array(128), new Float32Array(128)];
    assert(processor.process([], [output]));
    return output;
  }
  try {
    for (const [block, hz] of [[10, 3906.25], [55, 15625], [96, 3906.25]]) {
      while (player.frames < block * 128) assert.deepEqual(render(player), render(control));
      const position = player.frames;
      player.setPaused(true);
      assert.equal(player.monitor.clock / player.monitor.divisor, hz);
      assert.deepEqual(player.monitor.sample, pdx.subarray(768));
      player.audition({sample: 'play'});
      const expectedEnd = 2 * length * sampleRate / hz;
      let lastAudible = -1;
      for (let frame = 0; frame < expectedEnd + 128; frame += 128) {
        const [left] = render(player);
        for (let i = 0; i < left.length; i++) if (Math.abs(left[i]) > 1e-5) lastAudible = frame + i;
      }
      assert(Math.abs(lastAudible + 1 - expectedEnd) <= 1);
      assert.equal(player.frames, position);
      player.setPaused(false);
      assert.deepEqual(render(player), render(control));
    }
  } finally {
    player.dispose();
    control.dispose();
  }
});

test('seeking back into a streamed PCM8 fade reproduces both audio outputs through EOF', async () => {
  const bank=new Uint8Array(768+8192),view=new DataView(bank.buffer);
  for (const slot of [0,1]) {
    const offset=768+4096*slot;
    view.setUint32(8*slot,offset);view.setUint32(8*slot+4,4096);
    for (let i=0;i<4096;i++) bank[offset+i]=(i*37+slot*91)&255;
  }
  function score(padding) {
    const end=[0xf1,0],tracks=Array(16).fill(end);
    function repeat(body) {
      const back=-(body.length+3);
      return [0xf6,201,0,...body,0xf5,back>>8,back];
    }
    // Reissuing PCM8 enable adds interpreter work without changing the audio.
    tracks[0]=[0xe8,0xff,255,...repeat([23]),0xe7,1,0,127,...end];
    for (const slot of [0,1]) {
      const note=0x80+slot;
      tracks[8+7*slot]=[0xfc,slot+1,0xfb,15,0xed,slot?3:1,
        ...repeat([...Array(padding).fill(0xe8),note,15,7]),note,219,...end];
    }
    return trackSong(tracks,'KIT');
  }
  const long=await prepareMdxPlayback(score(700),bank);
  assert.ok(long.repeat);
  const control=await createProcessor(mdxPlayback(score(0),bank));
  const streamed=await createProcessor(long.bytes,true,long.repeat);
  function block(processor,count) {
    const out=[new Float32Array(count),new Float32Array(count)];
    processor.process([],[out]);
    return out;
  }
  try {
    const target=Math.round((201*24+30)*1024/4000000*sampleRate);
    while (control.frames<target) {
      const count=Math.min(128,target-control.frames);
      assert.deepEqual(block(streamed,count),block(control,count));
      assert.ok(!control.done && !streamed.done);
    }
    block(streamed,128);
    streamed.port.onmessage({data:{seek:target/sampleRate,seekId:1,paused:false}});
    assert.ok(streamed.frames>0 && streamed.frames<=target);
    while (streamed.seek) {
      const before=streamed.frames;
      block(streamed,128);
      assert.ok(!streamed.done && (!streamed.seek || streamed.frames>before));
    }
    assert.equal(streamed.frames,target);
    const audible=[false,false];
    while (!control.done) {
      const expected=block(control,128);
      assert.deepEqual(block(streamed,128),expected);
      assert.equal(streamed.frames,control.frames);
      assert.equal(streamed.done,control.done);
      expected.forEach((wave,side)=>{if (wave.some(value=>value!==0)) audible[side]=true;});
    }
    assert.deepEqual(audible,[true,true]);
  } finally {
    streamed.dispose();
    control.dispose();
  }
});

test('MSM6258 preview edits a muted capture independently of live register changes', async () => {
  const processor=await createProcessor();
  try {
    const target=processor.player.engine.vgmTargets.okim6258;
    target.writeRegister(0,2);
    for (const byte of [0x11,0x77,0x77,0x22]) target.writeRegister(1,byte);
    processor.audition({pcmRegisters:{pan:3,clock:4000000,divisor:768}});
    processor.setPaused(true);
    assert.equal(processor.monitor.pan,3);
    assert.equal(processor.monitor.clock,4000000);
    assert.equal(processor.monitor.divisor,768);
    processor.audition({pcmSettings:{pan:2,flags:12,clock:8000000,divisor:512,start:1,end:3}});
    processor.audition({sample:'play'});
    const output=[new Float32Array(128),new Float32Array(128)];
    processor.process([],[output]);
    assert.deepEqual(output.map(side=>side.some(v=>Math.abs(v)>0.00001)),[false,true]);
    processor.snapshot(true,true);
    assert.deepEqual([...processor.monitor.sample],[0x77,0x77]);
    assert.equal(processor.monitor.flags,12);
    assert.equal(processor.monitor.pan,2);
    processor.setPaused(false);
    assert.equal(processor.monitor.pan,3);
    assert.equal(processor.monitor.divisor,768);
  } finally {processor.dispose();}
});

test('X1 VGM routes PSG register commands and mutes channel A independently', async () => {
  const bytes=vgmBytes([0xa0,0,120,0xa0,1,0,0xa0,7,0x3e,0xa0,8,15,0x61,255,127,0x66]);
  new DataView(bytes.buffer).setUint32(0x74,2000000,true);
  bytes[0x78]=0x10;
  bytes[0x79]=1;
  const header=new Ym2612VGM(bytes).header;
  const psgBinary=await readFile(new URL('../generated/ay8910_wasm.wasm',import.meta.url));
  const processor=new Processor({processorOptions:{bytes,header,psgBinary,levels:[1,1,.7]}});
  await processor.initialized;
  try {
    const signal=()=>{
      const output=[new Float32Array(256),new Float32Array(256)];
      processor.process([],[output]);
      return Math.max(...output[0])-Math.min(...output[0]);
    };
    assert.ok(signal()>.01);
    processor.port.onmessage({data:{muteMask:1<<9}});
    const drain=()=>{ const blocks=Math.ceil(processor.player.queuedFrames/256); for(let i=0;i<blocks;i++) signal(); };
    drain();
    assert.ok(signal()<.0001);
    processor.port.onmessage({data:{muteMask:0}});
    drain();
    assert.ok(signal()>.01);
    assert.equal(processor.psgRegisters[8],15);
  } finally {processor.finish();}
});

test('X1 FM and PSG resume at the same samples after paused keyboard audition', async () => {
  const {x1PsgSong}=await import('../../test/support/x1-psg-song.mjs');
  const bytes=x1PsgSong(), header=new Ym2612VGM(bytes).header;
  const binary=name=>readFile(new URL('../generated/'+name+'_wasm.wasm',import.meta.url));
  const [fmBinary,psgBinary]=await Promise.all([binary('ym2151'),binary('ay8910')]);
  const options={processorOptions:{bytes,header,fmBinary,psgBinary,levels:[.88,.32,.7]}};
  const control=new Processor(options),audition=new Processor(options);
  function render(processor){
    const stereo=[new Float32Array(128),new Float32Array(128)];
    processor.process([],[stereo]);
    return stereo;
  }
  try {
    await Promise.all([control.initialized,audition.initialized]);
    for(let i=0;i<30;i++) assert.deepEqual(render(audition),render(control));
    audition.setPaused(true);
    // Keyboard PSG has a separate output bus; only the song worklet is frozen.
    for(let i=0;i<120;i++) render(audition);
    audition.setPaused(false);
    for(let i=0;i<300;i++) assert.deepEqual(render(audition),render(control));
  } finally {control.dispose();audition.dispose();}
});
