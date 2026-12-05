// SPDX-License-Identifier: BSD-3-Clause
import assert from 'node:assert/strict';
import {captureTrace} from './trace.mjs';
import {loopStart,loopWave} from './stimulus.mjs';
import {keyFrequency} from '../pcm-voice.mjs';
import {Mp2kInstrument} from '../instrument.mjs';

const [archive]=process.argv.slice(2);
if (!archive) throw Error('Pass the Klonoa GSF ZIP path');
const frames=64, frameLength=224, firstSample=480;
function makeInstrument(speed,depth) {
  const chip=new Mp2kInstrument();
  chip.reverbDepth=0;
  chip.trackSamples[0]={samples:Int8Array.from([...loopWave,99]),rate:13379,rootKey:60,loop:true,loopStart,
    adsr:{attack:255,decay:255,sustain:255,release:128}};
  chip.setPitchLfo(0,speed,depth);
  return chip;
}
let compared=0;
for (const speed of [0,8,16]) for (const depth of [0,4,8]) for (const delay of [0,1,4]) {
  const mode='lfo-'+[speed,depth,delay].join('-');
  const t=captureTrace(archive,'01b Title.minigsf',1,mode,36);
  const changes=new Map(t.pitchClocks.map((clock,i)=>[Math.round((clock-t.pitchClocks[0])/280896),t.pitch[i]]));
  const chip=makeInstrument(speed,depth);
  chip.noteOn(1,0,60,8,127);
  const right=new Int8Array(frames*frameLength),left=new Int8Array(right.length);
  let observed;
  for (let frame=0;frame<frames;frame++) {
    observed=changes.get(frame) ?? observed;
    const phase=((frame+1)*speed)%256;
    const triangle=phase<64 ? phase : phase<192 ? 128-phase : phase-256;
    const offset=Math.floor(triangle*depth/64)/16;
    const hz=keyFrequency(13379*1024,60+offset,60);
    assert.equal(hz,observed,mode+' update '+frame);
    const start=frame*frameLength;
    chip.render(right.subarray(start,start+frameLength),left.subarray(start,start+frameLength));
  }
  for (const [side,actual] of [['A',right],['B',left]]) {
    const expected=t[side].slice(firstSample,firstSample+actual.length);
    assert.deepEqual(actual,Int8Array.from(expected,e=>e.value),mode+' FIFO '+side);
    compared+=actual.length;
  }
}
console.log('27 held-note LFO conditions: 64 pitch updates each and '+compared+' FIFO bytes match.');

function compareNoteSequence(mode,speed,shape,checkPhase=false) {
  let bytes=0;
  const t=captureTrace(archive,'01b Title.minigsf',1,mode,36);
  if (mode.startsWith('lfo-ram-')) assert.deepEqual(t.depths,[Number(mode.split('-')[4])]);
  const chip=makeInstrument(speed,8);
  const slotHz=Array(chip.slots.length).fill(0);
  const frameOf=clock=>Math.round((clock-t.pitchClocks[0])/280896);
  const phases=new Map(t.phaseChanges.map(e=>[frameOf(e.clock),e.phase]));
  let cursor=0;
  for (let frame=0;frame<frames;frame++) {
    if (frame===0) chip.noteOn(1,0,60,8,127);
    if (shape==='gap' && frame===4) chip.noteOff(1);
    if (frame===13 && shape!=='held') {
      if (shape==='repeat') chip.noteOff(1);
      chip.noteOn(2,0,shape==='overlap' ? 64 : 60,8,127);
    }
    const right=new Int8Array(frameLength),left=new Int8Array(frameLength);
    chip.render(right,left);
    if (checkPhase) assert.equal(phases.get(frame),chip.pitchLfo[0].phase,mode+' phase update '+frame);
    const start=firstSample+frame*frameLength;
    for (const [side,out] of [['A',right],['B',left]]) {
      const expected=Int8Array.from(t[side].slice(start,start+frameLength),e=>e.value);
      assert.deepEqual(out,expected,mode+' FIFO '+side+' update '+frame);
      bytes+=out.length;
    }
    while (cursor<t.slotPitch.length) {
      const event=t.slotPitch[cursor];
      if (frameOf(event.clock)>frame) break;
      slotHz[event.slot]=event.hz;
      cursor++;
    }
    assert.deepEqual(chip.slots.map(v=>v ? keyFrequency(v.rate,v.playKey+(v.pitchOffset ?? 0),v.root) : 0),
      slotHz,mode+' slot pitch update '+frame);
  }
  return bytes;
}
let pairBytes=0;
for (const shape of ['gap','overlap','repeat']) for (const speed of [8,16]) for (const delay of [0,1,4]) {
  pairBytes+=compareNoteSequence('lfo-'+[speed,8,delay,shape].join('-'),speed,shape);
}
console.log('18 repeated and overlapping note conditions: slot frequencies and '+pairBytes+' FIFO bytes match.');

const held=captureTrace(archive,'01b Title.minigsf',1,'lfo-16-8-0-controls',36);
const chip=makeInstrument(16,8);
chip.noteOn(1,0,60,8,127);
for (let f=0;f<frames;f++) {
  if (f===7) chip.setPitchLfo(0,0,8);
  if (f===15 || f===30) chip.setPitchLfo(0,16,8);
  if (f===22) chip.setPitchLfo(0,16,0);
  const a=new Int8Array(frameLength),b=new Int8Array(frameLength);
  chip.render(a,b);
  const start=firstSample+f*frameLength;
  for (const [side,actual] of [['A',a],['B',b]])
    assert.deepEqual(actual,Int8Array.from(held[side].slice(start,start+frameLength),e=>e.value),'live LFO '+side+' frame '+f);
}
console.log('Held PCM speed freeze/resume and depth reset match both FIFOs.');

let liveDelayBytes=0;
for (const speed of [8,16]) for (const shape of ['held','overlap']) {
  for (const delay of [0,1,4,12]) {
    const mode='lfo-'+speed+'-8-0-write-'+delay+'-'+shape;
    liveDelayBytes+=compareNoteSequence(mode,speed,shape,true);
  }
}
console.log('16 mid-note delay conditions: track phase, slot frequencies and '+liveDelayBytes+' FIFO bytes match.');

// Pin the presumed delay field separately from the sequencer command.
for (const delay of [1,4]) for (const shape of ['gap','repeat','overlap']) {
  compareNoteSequence('lfo-ram-16-8-'+delay+'-'+shape,16,shape,true);
}
console.log('Six forced track-delay cases retain phase, slot frequencies and both FIFOs.');
