// SPDX-License-Identifier: BSD-3-Clause
import test from 'node:test';
import assert from 'node:assert/strict';
import {captureHes} from './hes/capture.js';
import {createHuc6280Cursor} from './huc6280_monitor.js';

test('HES entry receives the subtune ID and writes to the shared PSG monitor',()=>{
  // STA $0800 selects the channel using the entry accumulator.
  const program=[0x8d,0x00,0x08,0xa9,0x95,0x8d,0x04,0x08,0x60];
  const image=new Uint8Array(32+program.length);
  image.set([72,69,83,77,0,2,0,0x40,255,248,1]);
  image.set([68,65,84,65,program.length,0,0,0,0,0x20],16);
  image.set(program,32);
  for(const track of [undefined,4]){
    const {buffer,sourceHeader}=captureHes(image,{track,seconds:.1});
    const state=createHuc6280Cursor(buffer).read(4410);
    assert.equal(sourceHeader.track,track??2);
    assert.equal(state.registers[track??2][4],0x95);
    assert.equal(sourceHeader.psgWrites,2);
  }
});

test('an explicit HES duration may exceed two minutes', () => {
  const idle = [0xa9,7,0x8d,2,0x14,0x60]; // Mask IRQs, then return.
  const image = new Uint8Array(32 + idle.length);
  image.set([72,69,83,77,0,0,0,0x40,255,248,1]);
  image.set([68,65,84,65,idle.length,0,0,0,0,0x20],16);
  image.set(idle,32);
  for (const [seconds, expected] of [[7,7], [122,122]]) {
    const {buffer} = captureHes(image, {seconds});
    assert.equal(new DataView(buffer).getUint32(0x18,true), expected * 44100);
  }
});

test('untimed driver keeps its state past 120 seconds and restarts only on reset',async()=>{
  const {registerContinuousHes,useContinuousHes}=await import('./hes/continuous.js');
  const {Ym2612VGM}=await import('../js/ym2612vgm.js');
  const program=[0xa9,7,0x8d,2,0x14,0xa9,0x95,0x8d,4,8,0x60];
  const image=new Uint8Array(32+program.length);
  image.set([72,69,83,77,0,0,0,0x40,255,248,1]);
  image.set([68,65,84,65,program.length,0,0,0,0,0x20],16);
  image.set(program,32);
  const {buffer}=captureHes(image,{seconds:.1});
  registerContinuousHes(buffer,image,0);
  const parser=useContinuousHes(new Ym2612VGM(buffer),buffer);
  let writes=0;
  function playUntil(target) {
    let time=0;
    while(time<target){
      const event=parser.playStep({huc6280:{writeRegister(){writes++;}}});
      assert.notEqual(event.type,'end');
      if(event.type==='wait')time+=event.samples;
    }
  }
  playUntil(121*44100);
  assert.equal(parser.header.totalSamples,0);
  assert.equal(writes,1);
  parser.reset();
  playUntil(44100);
  assert.equal(writes,2);
});
